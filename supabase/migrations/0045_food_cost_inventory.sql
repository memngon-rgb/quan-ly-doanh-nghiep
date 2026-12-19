-- MỀM · Food cost dùng giá vốn iPOS Inventory (inv_cost_monthly) làm nguồn chính.
-- Tháng nào chưa có giá vốn Inventory thì tạm dùng D01 cũ (fin_item_cost_monthly) như trước.
-- Chỉ thêm / thay view, chạy lại an toàn. Cần chạy 0042 trước.

-- 1) Kho Inventory ↔ chi nhánh workspace (ghép theo tên, không ghi mã thật vào file)
create table if not exists public.inv_warehouse_branch (
  warehouse_id text primary key,
  branch_id    uuid not null references public.branches(id)
);
insert into public.inv_warehouse_branch (warehouse_id, branch_id)
select w.wid, b.id
  from (values ('X55DRP288PVX', '%cửu long%'), ('Z16KG3GLLQ9X', '%thảo điền%'), ('X3KQ24248J2X', '%nguyễn trãi%')) w(wid, pat)
  join public.branches b on lower(b.name) like w.pat
on conflict (warehouse_id) do nothing;

alter table public.inv_warehouse_branch enable row level security;
drop policy if exists inv_warehouse_branch_select on public.inv_warehouse_branch;
create policy inv_warehouse_branch_select on public.inv_warehouse_branch for select using (public.has_perm('finance.report'));
grant select on public.inv_warehouse_branch to authenticated;

-- 2) Giá vốn từng món bán: Inventory trước, D01 sau (thêm cột cost_source ở cuối)
create or replace view public.v_item_food_cost with (security_invoker = on) as
select s.branch_id, s.sale_date, s.source, s.item_code, s.item_name, s.qty, s.revenue,
       coalesce(inv.unit_cost, own.unit_cost, oth.unit_cost)               as unit_cost,
       coalesce(inv.month, own.month, oth.month)                           as cost_month,
       round(s.qty * coalesce(inv.unit_cost, own.unit_cost, oth.unit_cost)) as cost,
       case when inv.unit_cost is not null then 'inventory'
            when coalesce(own.unit_cost, oth.unit_cost) is not null then 'd01' end as cost_source
  from fin_item_sales s
  left join lateral (
    select c.avg_price as unit_cost, c.month
      from inv_cost_monthly c
      join inv_warehouse_branch w on w.warehouse_id = c.warehouse_id
     where w.branch_id = s.branch_id and c.item_id = s.item_code
       and c.month <= date_trunc('month', s.sale_date) and c.avg_price > 0
     order by c.month desc limit 1) inv on true
  left join lateral (
    select c.unit_cost, c.month from fin_item_cost_monthly c
     where c.branch_id = s.branch_id and c.item_code = s.item_code
       and c.month <= date_trunc('month', s.sale_date) and c.qty > 0
     order by c.month desc limit 1) own on inv.unit_cost is null
  left join lateral (
    select sum(c.material_cost) / nullif(sum(c.qty), 0) as unit_cost, max(c.month) as month
      from fin_item_cost_monthly c
     where c.item_code = s.item_code and c.qty > 0
       and c.month = (select max(c2.month) from fin_item_cost_monthly c2
                       where c2.item_code = s.item_code and c2.month <= date_trunc('month', s.sale_date))
  ) oth on inv.unit_cost is null and own.unit_cost is null;

-- 3) Gộp theo tháng (trang Giá vốn & food cost): gộp bán trước rồi mới tra giá vốn, nhanh hơn nhiều
create or replace view public.v_item_food_cost_month with (security_invoker = on) as
with s as (
  select branch_id, date_trunc('month', sale_date)::date as month, source, item_code,
         max(item_name) as item_name, sum(qty) as qty, sum(revenue) as revenue
    from fin_item_sales group by 1, 2, 3, 4
)
select s.branch_id, s.month, s.source, s.item_code, s.item_name, s.qty, s.revenue,
       coalesce(inv.unit_cost, own.unit_cost, oth.unit_cost)               as unit_cost,
       coalesce(inv.month, own.month, oth.month)                           as cost_month,
       round(s.qty * coalesce(inv.unit_cost, own.unit_cost, oth.unit_cost)) as cost,
       case when inv.unit_cost is not null then 'inventory'
            when coalesce(own.unit_cost, oth.unit_cost) is not null then 'd01' end as cost_source
  from s
  left join lateral (
    select c.avg_price as unit_cost, c.month
      from inv_cost_monthly c
      join inv_warehouse_branch w on w.warehouse_id = c.warehouse_id
     where w.branch_id = s.branch_id and c.item_id = s.item_code
       and c.month <= s.month and c.avg_price > 0
     order by c.month desc limit 1) inv on true
  left join lateral (
    select c.unit_cost, c.month from fin_item_cost_monthly c
     where c.branch_id = s.branch_id and c.item_code = s.item_code
       and c.month <= s.month and c.qty > 0
     order by c.month desc limit 1) own on inv.unit_cost is null
  left join lateral (
    select sum(c.material_cost) / nullif(sum(c.qty), 0) as unit_cost, max(c.month) as month
      from fin_item_cost_monthly c
     where c.item_code = s.item_code and c.qty > 0
       and c.month = (select max(c2.month) from fin_item_cost_monthly c2
                       where c2.item_code = s.item_code and c2.month <= s.month)
  ) oth on inv.unit_cost is null and own.unit_cost is null;

grant select on public.v_item_food_cost, public.v_daily_food_cost, public.v_item_food_cost_month to authenticated;
notify pgrst, 'reload schema';
