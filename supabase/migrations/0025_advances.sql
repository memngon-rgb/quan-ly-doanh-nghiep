-- =====================================================================
-- 0025_advances.sql  |  TẠM ỨNG (ai ứng, bao nhiêu, ngày nào) VÀ QUYẾT TOÁN
-- Chỉ THÊM bảng. Chạy lại nhiều lần vẫn an toàn.
-- Mỗi dòng adv_advances là một khoản tạm ứng cho một người, có thể gắn với khoản chi trong Sổ thu chi.
-- Mỗi dòng adv_items là một khoản đã chi thật từ tiền tạm ứng (có danh mục, chi nhánh),
-- hoặc gắn một phiếu đề nghị thanh toán (pay_orders). Dùng quyền payable.view / payable.edit.
-- =====================================================================

create table if not exists public.adv_advances (
  id uuid primary key default gen_random_uuid(),
  person_name text not null,                          -- tạm ứng cho ai
  amount bigint not null check (amount > 0),
  advance_date date not null,
  purpose text not null default '',                   -- mục đích dự kiến
  tx_id uuid references public.fin_transactions (id) on delete set null,  -- khoản chi trong sổ (nếu có)
  status text not null default 'open' check (status in ('open', 'cancelled')),
  note text not null default '',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists adv_advances_date_idx on public.adv_advances (advance_date);
create unique index if not exists adv_advances_tx_uq on public.adv_advances (tx_id) where tx_id is not null;

create table if not exists public.adv_items (
  id uuid primary key default gen_random_uuid(),
  advance_id uuid not null references public.adv_advances (id) on delete cascade,
  spent_date date not null,
  amount bigint not null check (amount > 0),
  description text not null default '',
  category_id uuid references public.fin_categories (id) on delete set null,
  branch_id uuid references public.branches (id) on delete set null,
  pay_order_id uuid references public.pay_orders (id) on delete set null,  -- phiếu đề nghị thanh toán (nếu có)
  note text not null default '',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists adv_items_adv_idx on public.adv_items (advance_id);

alter table public.adv_advances enable row level security;
alter table public.adv_items enable row level security;

drop policy if exists adv_advances_select on public.adv_advances;
drop policy if exists adv_advances_write on public.adv_advances;
create policy adv_advances_select on public.adv_advances for select
  using (public.has_perm('payable.view') or public.has_perm('payable.edit'));
create policy adv_advances_write on public.adv_advances for all
  using (public.has_perm('payable.edit')) with check (public.has_perm('payable.edit'));

drop policy if exists adv_items_select on public.adv_items;
drop policy if exists adv_items_write on public.adv_items;
create policy adv_items_select on public.adv_items for select
  using (public.has_perm('payable.view') or public.has_perm('payable.edit'));
create policy adv_items_write on public.adv_items for all
  using (public.has_perm('payable.edit')) with check (public.has_perm('payable.edit'));

notify pgrst, 'reload schema';
