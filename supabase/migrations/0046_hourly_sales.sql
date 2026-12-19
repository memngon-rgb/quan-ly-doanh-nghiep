-- =====================================================================
-- 0046_hourly_sales.sql  |  DOANH THU THEO GIỜ (từ giờ trên hoá đơn trong file iPOS D5)
-- Chỉ THÊM. Chạy lại nhiều lần vẫn an toàn. Chạy sau 0045.
-- Apps Script MEM_WEB_SYNC.gs ghi bảng này cùng lúc với fin_daily_channels (xoá rồi ghi lại theo chi nhánh + ngày).
-- Một dòng = một chi nhánh, một ngày, một giờ (0..23 giờ VN), một kênh (cột "Nguồn" giữ nguyên tên như fin_daily_channels).
--   net    = cộng "Tổng tiền" (doanh thu thuần) của các dòng trong giờ đó
--   orders = số hoá đơn khác nhau; một hoá đơn tính vào giờ của dòng đầu tiên
-- =====================================================================

create table if not exists public.fin_hourly_sales (
  branch_id uuid not null references public.branches (id),
  sale_date date not null,
  hour smallint not null check (hour between 0 and 23),
  channel text not null,
  orders int not null default 0,
  net bigint not null default 0,
  created_at timestamptz not null default now(),
  primary key (branch_id, sale_date, hour, channel)
);
create index if not exists fin_hourly_sales_date_idx on public.fin_hourly_sales (sale_date);

alter table public.fin_hourly_sales enable row level security;

drop policy if exists fin_hourly_select on public.fin_hourly_sales;
drop policy if exists fin_hourly_write on public.fin_hourly_sales;

create policy fin_hourly_select on public.fin_hourly_sales for select
  using (public.can_access_branch(branch_id) and (public.has_perm('finance.report') or public.has_perm('mkt.view')));
create policy fin_hourly_write on public.fin_hourly_sales for all
  using (public.can_access_branch(branch_id) and public.has_perm('finance.import'))
  with check (public.can_access_branch(branch_id) and public.has_perm('finance.import'));

grant select, insert, update, delete on public.fin_hourly_sales to authenticated;
-- Apps Script dùng khoá service_role (bỏ qua RLS) nhưng vẫn cần GRANT
grant select, insert, update, delete on public.fin_hourly_sales to service_role;

notify pgrst, 'reload schema';
