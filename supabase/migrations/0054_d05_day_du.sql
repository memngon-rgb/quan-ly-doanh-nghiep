-- =====================================================================
-- 0054_d05_day_du.sql  |  LƯU ĐỦ D5: TỪNG DÒNG HOÁ ĐƠN iPOS
-- Chỉ THÊM. Chạy lại nhiều lần vẫn an toàn.
-- Apps Script MEM_WEB_SYNC.gs ghi bảng này mỗi sáng (xoá rồi ghi lại theo chi nhánh + ngày).
-- Đủ mọi cột D5, TRỪ tên khách và số điện thoại. Cột iPOS mới thêm sau này nằm ở "extra".
-- =====================================================================
create table if not exists public.fin_d05_lines (
  branch_id uuid not null references public.branches (id),
  sale_date date not null,
  line_no int not null,                 -- thứ tự dòng của chi nhánh trong file
  pos_id text, bill_id text, bill_no text, sold_at text, sold_time text,
  channel text, pay_method text, area text, table_name text, staff text,
  item_code text, item_name text, item_group text, item_type text, combo_code text, unit text,
  qty numeric not null default 0, list_price numeric not null default 0, price numeric not null default 0,
  gross numeric not null default 0, discount numeric not null default 0, merchant_discount numeric not null default 0,
  marketing_fee numeric not null default 0, voucher numeric not null default 0, service_fee numeric not null default 0,
  vat_rate numeric not null default 0, vat numeric not null default 0, withholding_tax numeric not null default 0,
  vat_discount numeric not null default 0, ship_fee numeric not null default 0, net_ex_vat numeric not null default 0,
  commission numeric not null default 0, net_with_commission numeric not null default 0, net numeric not null default 0,
  guests numeric not null default 0,
  promo_name text, voucher_code text, item_note text, bill_note text,
  extra jsonb,
  primary key (branch_id, sale_date, line_no)
);

alter table public.fin_d05_lines enable row level security;
drop policy if exists fin_d05_lines_select on public.fin_d05_lines;
create policy fin_d05_lines_select on public.fin_d05_lines for select
  using ((select public.has_perm('finance.report')) and public.can_access_branch(branch_id));

revoke all on public.fin_d05_lines from anon, authenticated;
grant select on public.fin_d05_lines to authenticated;
grant select, insert, update, delete on public.fin_d05_lines, public.fin_item_sales to service_role;

notify pgrst, 'reload schema';
