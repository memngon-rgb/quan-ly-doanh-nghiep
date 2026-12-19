-- =====================================================================
-- 0043_marketing_daily.sql  |  MARKETING · BÁO CÁO KINH DOANH NGÀY + ĐO HIỆU QUẢ SẢN PHẨM MỚI
-- Chỉ THÊM. Chạy lại nhiều lần vẫn an toàn. Chạy sau 0042.
-- 1) Cho người có quyền mkt.view ĐỌC (không sửa) doanh thu theo kênh và theo món (dữ liệu iPOS D5),
--    vẫn giới hạn theo chi nhánh được xem. Không mở fin_transactions (thu chi) hay số liệu tài chính khác.
-- 2) Bảng mkt_product_launches: sản phẩm mới cần đo hiệu quả.
-- =====================================================================

drop policy if exists fin_chan_select_mkt on public.fin_daily_channels;
create policy fin_chan_select_mkt on public.fin_daily_channels for select
  using (public.can_access_branch(branch_id) and public.has_perm('mkt.view'));

drop policy if exists fin_item_sales_select_mkt on public.fin_item_sales;
create policy fin_item_sales_select_mkt on public.fin_item_sales for select
  using (public.can_access_branch(branch_id) and public.has_perm('mkt.view'));

create table if not exists public.mkt_product_launches (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  item_codes text[] not null check (cardinality(item_codes) > 0),  -- mã món iPOS (một sản phẩm có thể nhiều mã)
  launch_date date not null,
  target_qty_per_day numeric check (target_qty_per_day is null or target_qty_per_day > 0),
  note text not null default '',
  is_active boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.mkt_product_launches enable row level security;
drop policy if exists mkt_launch_select on public.mkt_product_launches;
drop policy if exists mkt_launch_write on public.mkt_product_launches;
create policy mkt_launch_select on public.mkt_product_launches for select
  using (public.has_perm('mkt.view') or public.has_perm('mkt.edit'));
create policy mkt_launch_write on public.mkt_product_launches for all
  using (public.has_perm('mkt.edit')) with check (public.has_perm('mkt.edit'));
grant select, insert, update, delete on public.mkt_product_launches to authenticated;

notify pgrst, 'reload schema';
