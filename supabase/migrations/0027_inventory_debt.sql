-- =====================================================================
-- 0027_inventory_debt.sql  |  CÔNG NỢ NCC THEO INVENTORY
-- Nợ hàng hóa lấy từ báo cáo "Công nợ nhà cung cấp" của iPOS Inventory (nhập file).
-- Lệnh chuyển tiền chỉ là bước trả. Chỉ THÊM bảng/cột, chạy lại an toàn. Cần chạy sau 0026.
-- =====================================================================

create table if not exists public.pay_ivt_balances (
  id uuid primary key default gen_random_uuid(),
  as_of date not null,                       -- ngày chốt số của lần nhập
  code text not null,                        -- mã nhà cung cấp trên Inventory
  name text not null default '',
  opening bigint not null default 0,
  purchases bigint not null default 0,
  returns bigint not null default 0,
  payments bigint not null default 0,
  closing bigint not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (as_of, code)
);

-- Đối tác (người nhận tiền) ứng với nhà cung cấp nào trên Inventory
create table if not exists public.pay_ivt_links (
  partner_id uuid primary key references public.pay_partners (id) on delete cascade,
  code text not null
);

alter table public.pay_ivt_balances enable row level security;
alter table public.pay_ivt_links enable row level security;
grant select, insert, update, delete on public.pay_ivt_balances, public.pay_ivt_links to authenticated;

drop policy if exists pay_ivt_balances_select on public.pay_ivt_balances;
drop policy if exists pay_ivt_balances_write on public.pay_ivt_balances;
create policy pay_ivt_balances_select on public.pay_ivt_balances for select
  using (public.has_perm('payable.view') or public.has_perm('payable.edit') or public.has_perm('debt.view'));
create policy pay_ivt_balances_write on public.pay_ivt_balances for all
  using (public.has_perm('payable.edit')) with check (public.has_perm('payable.edit'));

drop policy if exists pay_ivt_links_select on public.pay_ivt_links;
drop policy if exists pay_ivt_links_write on public.pay_ivt_links;
create policy pay_ivt_links_select on public.pay_ivt_links for select
  using (public.has_perm('payable.view') or public.has_perm('payable.edit'));
create policy pay_ivt_links_write on public.pay_ivt_links for all
  using (public.has_perm('payable.edit')) with check (public.has_perm('payable.edit'));

-- Khoản nợ hàng hóa ở Tổng nợ tự lấy số theo lần nhập Inventory mới nhất
alter table public.debt_accounts add column if not exists source text not null default 'manual';
update public.debt_accounts set source = 'inventory'
  where name = 'Nhà cung cấp hàng hoá (theo Inventory)' and source <> 'inventory';

notify pgrst, 'reload schema';
