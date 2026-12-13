-- MỀM · Food cost % = D05 (món bán theo nguồn) × giá vốn/phần iPOS D01
-- 1) Bán theo món, theo ngày/chi nhánh/nguồn (nạp từ D05 qua Apps Script)
create table if not exists public.fin_item_sales (
  branch_id  uuid not null references public.branches(id),
  sale_date  date not null,
  source     text not null,
  item_code  text not null,
  item_name  text,
  qty        numeric not null default 0,
  revenue    bigint  not null default 0,
  created_at timestamptz not null default now(),
  primary key (branch_id, sale_date, source, item_code)
);

-- 2) Giá vốn NVL theo món, theo tháng/chi nhánh (từ iPOS Inventory, báo cáo D01 Giá thành sản phẩm)
create table if not exists public.fin_item_cost_monthly (
  branch_id     uuid not null references public.branches(id),
  month         date not null,
  item_code     text not null,
  item_name     text,
  qty           numeric not null default 0,
  material_cost bigint  not null default 0,
  unit_cost     numeric generated always as (case when qty > 0 then material_cost / qty end) stored,
  source        text not null default 'iPOS D01',
  created_at    timestamptz not null default now(),
  primary key (branch_id, month, item_code)
);

alter table public.fin_item_sales enable row level security;
alter table public.fin_item_cost_monthly enable row level security;
drop policy if exists fin_item_sales_select on public.fin_item_sales;
create policy fin_item_sales_select on public.fin_item_sales for select
  using (can_access_branch(branch_id) and has_perm('finance.report'));
drop policy if exists fin_item_sales_write on public.fin_item_sales;
create policy fin_item_sales_write on public.fin_item_sales for all
  using (can_access_branch(branch_id) and has_perm('finance.import'));
drop policy if exists fin_item_cost_select on public.fin_item_cost_monthly;
create policy fin_item_cost_select on public.fin_item_cost_monthly for select
  using (can_access_branch(branch_id) and has_perm('finance.report'));
drop policy if exists fin_item_cost_write on public.fin_item_cost_monthly;
create policy fin_item_cost_write on public.fin_item_cost_monthly for all
  using (can_access_branch(branch_id) and has_perm('finance.import'));

-- 3) RPC nạp món D05 cho 1 ngày (Apps Script gọi, cùng token với ingest_d05)
create or replace function public.ingest_d05_items(p_token text, p_file_day date, p_items jsonb)
returns json language plpgsql security definer set search_path to 'public' as $$
declare n int := 0;
begin
  if not exists (select 1 from d05_ingest_secret where token = p_token) then
    raise exception 'd05: invalid token';
  end if;
  delete from fin_item_sales
   where sale_date = p_file_day
     and branch_id in (select distinct (x->>'branch_id')::uuid from jsonb_array_elements(p_items) x);
  insert into fin_item_sales (branch_id, sale_date, source, item_code, item_name, qty, revenue)
  select (x->>'branch_id')::uuid, p_file_day, coalesce(nullif(x->>'source',''),'?'), x->>'item_code',
         max(x->>'item_name'), sum((x->>'qty')::numeric), sum(round((x->>'revenue')::numeric))::bigint
    from jsonb_array_elements(p_items) x
   where coalesce(x->>'item_code','') <> ''
   group by 1, 3, 4;
  get diagnostics n = row_count;
  return json_build_object('items', n);
end $$;

-- 4) RPC nạp giá vốn D01 cho 1 tháng
create or replace function public.ingest_item_cost(p_token text, p_month date, p_rows jsonb)
returns json language plpgsql security definer set search_path to 'public' as $$
declare n int := 0;
begin
  if not exists (select 1 from d05_ingest_secret where token = p_token) then
    raise exception 'd05: invalid token';
  end if;
  delete from fin_item_cost_monthly
   where month = date_trunc('month', p_month)::date
     and branch_id in (select distinct (x->>'branch_id')::uuid from jsonb_array_elements(p_rows) x);
  insert into fin_item_cost_monthly (branch_id, month, item_code, item_name, qty, material_cost)
  select (x->>'branch_id')::uuid, date_trunc('month', p_month)::date, x->>'item_code', max(x->>'item_name'),
         sum((x->>'qty')::numeric), sum(round((x->>'material_cost')::numeric))::bigint
    from jsonb_array_elements(p_rows) x
   group by 1, 3;
  get diagnostics n = row_count;
  return json_build_object('rows', n);
end $$;

-- 5) View: từng dòng bán × giá vốn/phần.
--    Giá vốn lấy tháng gần nhất <= tháng bán, cùng chi nhánh; nếu chi nhánh không có kho trên iPOS
--    (Nguyễn Trãi) thì lấy bình quân các chi nhánh khác của tháng đó.
create or replace view public.v_item_food_cost with (security_invoker = on) as
select s.branch_id, s.sale_date, s.source, s.item_code, s.item_name, s.qty, s.revenue,
       coalesce(own.unit_cost, oth.unit_cost)               as unit_cost,
       coalesce(own.month, oth.month)                       as cost_month,
       round(s.qty * coalesce(own.unit_cost, oth.unit_cost)) as cost
  from fin_item_sales s
  left join lateral (
    select c.unit_cost, c.month from fin_item_cost_monthly c
     where c.branch_id = s.branch_id and c.item_code = s.item_code
       and c.month <= date_trunc('month', s.sale_date) and c.qty > 0
     order by c.month desc limit 1) own on true
  left join lateral (
    select sum(c.material_cost) / nullif(sum(c.qty), 0) as unit_cost, max(c.month) as month
      from fin_item_cost_monthly c
     where c.item_code = s.item_code and c.qty > 0
       and c.month = (select max(c2.month) from fin_item_cost_monthly c2
                       where c2.item_code = s.item_code and c2.month <= date_trunc('month', s.sale_date))
  ) oth on own.unit_cost is null;

-- 6) View tổng theo ngày / chi nhánh / nguồn
create or replace view public.v_daily_food_cost with (security_invoker = on) as
select branch_id, sale_date, source,
       sum(revenue)                                             as revenue,
       sum(coalesce(cost, 0))                                   as cost,
       round(sum(coalesce(cost, 0)) / nullif(sum(revenue), 0), 4) as cost_pct,
       sum(case when unit_cost is null and revenue > 0 then revenue else 0 end) as revenue_no_cost,
       max(cost_month)                                          as cost_month
  from v_item_food_cost
 group by branch_id, sale_date, source;

grant select on public.v_item_food_cost, public.v_daily_food_cost to authenticated;
grant execute on function public.ingest_d05_items(text, date, jsonb), public.ingest_item_cost(text, date, jsonb) to anon, authenticated;
