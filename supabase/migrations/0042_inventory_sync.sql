-- MỀM · Đồng bộ iPOS Inventory lên workspace (skill "cap-nhat-inventory" chạy khi chủ nhắc).
-- 4 bảng: phiếu nhập từng dòng, giá vốn theo tháng (mọi hàng hoá, từng kho), công thức, nhật ký lần chạy.
-- Số liệu cost trên workspace LẤY NGUYÊN từ giá vốn Inventory (không tự tính lại) để hai nơi luôn khớp.
-- Chỉ thêm, chạy lại an toàn.

-- 1) Giá nhập: mỗi dòng của báo cáo "Chi tiết nhập mua hàng"
create table if not exists public.inv_purchase_lines (
  line_key       text primary key,              -- gr_id|item_id|thứ tự trong phiếu
  gr_id          text not null,
  gr_date        timestamptz not null,
  warehouse_id   text,
  warehouse_name text,
  supplier_id    text,
  supplier_name  text,
  item_id        text not null,
  item_name      text,
  item_class     text,
  unit           text,                          -- ĐVT trên phiếu
  qty            numeric,
  price          numeric,
  main_unit      text,                          -- ĐVT chính
  main_qty       numeric,
  main_price     numeric,                       -- giá / ĐVT chính, chưa VAT
  amount         numeric,
  vat            numeric,
  synced_at      timestamptz not null default now()
);
create index if not exists inv_purchase_lines_item on public.inv_purchase_lines (item_id, gr_date);
create index if not exists inv_purchase_lines_date on public.inv_purchase_lines (gr_date);

-- 2) Giá vốn theo tháng, từng kho, từng hàng hoá (NVL, BTP, món bán), lấy từ Kế toán → Tính giá vốn
create table if not exists public.inv_cost_monthly (
  month          date not null,                 -- ngày 1 của tháng
  warehouse_id   text not null,
  item_id        text not null,
  item_name      text,
  unit           text,
  opening_qty    numeric,
  opening_value  numeric,
  receipt_qty    numeric,
  receipt_value  numeric,
  avg_price      numeric,                       -- giá vốn / ĐVT
  source         text,                          -- RECIPE = món tính theo công thức
  computed_at    timestamptz,                   -- lúc Inventory tính
  synced_at      timestamptz not null default now(),
  primary key (month, warehouse_id, item_id)
);
create index if not exists inv_cost_monthly_item on public.inv_cost_monthly (item_id, month);

-- 3) Công thức chế biến đang hoạt động (định lượng; giá lưu trong dòng không dùng)
create table if not exists public.inv_recipes (
  recipe_id      text primary key,              -- id công thức trên Inventory
  code           text,
  item_id        text not null,
  item_name      text,
  unit           text,
  channel        text,                          -- TẠI CHỖ / MANG VỀ / GRAB / null = mọi kênh
  from_date      date,
  warehouses     text[] not null default '{}',
  active         boolean not null default true,
  lines          jsonb not null default '[]',   -- [{id, name, unit, qty}]
  ivt_created_at timestamptz,
  ivt_updated_at timestamptz,
  first_seen     timestamptz not null default now(),
  synced_at      timestamptz not null default now()
);
create index if not exists inv_recipes_item on public.inv_recipes (item_id);

-- 4) Nhật ký mỗi lần chạy
create table if not exists public.inv_sync_runs (
  id          bigserial primary key,
  ran_at      timestamptz not null default now(),
  ran_by      uuid default auth.uid(),
  cost_run_at timestamptz,                      -- lần "Chạy tính giá" trên Inventory trước khi kéo
  counts      jsonb not null default '{}',
  note        text not null default ''
);

do $$
declare t text;
begin
  foreach t in array array['inv_purchase_lines','inv_cost_monthly','inv_recipes','inv_sync_runs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for select using (public.has_perm(''finance.report''))', t || '_select', t);
    execute format('create policy %I on public.%I for all using (public.has_perm(''finance.import'')) with check (public.has_perm(''finance.import''))', t || '_write', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
grant usage, select on sequence public.inv_sync_runs_id_seq to authenticated;
