-- =====================================================================
-- 0018_receivables.sql  |  PHẢI THU KHÁCH HÀNG (công nợ khách đặt hàng)
-- Chỉ THÊM bảng. Chạy lại nhiều lần vẫn an toàn.
-- Mỗi dòng ar_invoices là một đơn hàng khách còn nợ; mỗi lần khách trả là một dòng ar_payments,
-- có thể gắn với khoản thu trong Sổ thu chi (fin_transactions).
-- =====================================================================

insert into public.permissions (code, module, label) values
  ('receivable.view', 'receivable', 'Phải thu khách: xem'),
  ('receivable.edit', 'receivable', 'Phải thu khách: thêm đơn, ghi nhận khách trả')
on conflict (code) do nothing;

insert into public.role_permissions (role, perm) values
  ('manager',    'receivable.view'),
  ('accountant', 'receivable.view'),
  ('accountant', 'receivable.edit')
on conflict do nothing;

create table if not exists public.ar_invoices (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null,
  customer_phone text not null default '',
  order_no text not null default '',                 -- mã đơn / số hóa đơn trên iPOS
  order_date date not null,                          -- ngày giao hoặc ngày xuất đơn
  due_date date,                                     -- hạn khách hẹn thanh toán (nếu có)
  branch_id uuid references public.branches (id) on delete set null,
  total bigint not null check (total >= 0),          -- tổng giá trị đơn
  status text not null default 'open' check (status in ('open', 'cancelled')),
  note text not null default '',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists ar_invoices_order_no_idx on public.ar_invoices (order_no);
create index if not exists ar_invoices_date_idx on public.ar_invoices (order_date);

create table if not exists public.ar_payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.ar_invoices (id) on delete cascade,
  amount bigint not null check (amount > 0),
  paid_date date not null,
  tx_id uuid references public.fin_transactions (id) on delete set null,  -- khoản thu trong sổ (nếu có)
  note text not null default '',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists ar_payments_inv_idx on public.ar_payments (invoice_id);
create unique index if not exists ar_payments_tx_uq on public.ar_payments (tx_id) where tx_id is not null;

alter table public.ar_invoices enable row level security;
alter table public.ar_payments enable row level security;

drop policy if exists ar_invoices_select on public.ar_invoices;
drop policy if exists ar_invoices_write on public.ar_invoices;
create policy ar_invoices_select on public.ar_invoices for select
  using (public.has_perm('receivable.view') or public.has_perm('receivable.edit'));
create policy ar_invoices_write on public.ar_invoices for all
  using (public.has_perm('receivable.edit')) with check (public.has_perm('receivable.edit'));

drop policy if exists ar_payments_select on public.ar_payments;
drop policy if exists ar_payments_write on public.ar_payments;
create policy ar_payments_select on public.ar_payments for select
  using (public.has_perm('receivable.view') or public.has_perm('receivable.edit'));
create policy ar_payments_write on public.ar_payments for all
  using (public.has_perm('receivable.edit')) with check (public.has_perm('receivable.edit'));
