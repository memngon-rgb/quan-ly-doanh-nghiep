-- =====================================================================
-- 0026_debts.sql  |  TỔNG NỢ (thuế, bảo hiểm, vay, người thân, lương, mặt bằng...)
-- Chỉ THÊM bảng. Chạy lại nhiều lần vẫn an toàn.
-- Công thức: còn nợ = số chốt ban đầu + phát sinh thêm - đã trả.
-- Quyền riêng debt.view / debt.edit: mặc định chỉ Chủ doanh nghiệp thấy.
-- =====================================================================

insert into public.permissions (code, module, label) values
  ('debt.view', 'debt', 'Tổng nợ: xem'),
  ('debt.edit', 'debt', 'Tổng nợ: thêm khoản nợ, ghi phát sinh và đã trả')
on conflict (code) do nothing;

create table if not exists public.debt_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  grp text not null default 'other' check (grp in ('state', 'loan', 'family', 'salary_rent', 'other')),
  schedule text not null default 'none' check (schedule in ('daily', 'monthly', 'overdue', 'none')),
  period_amount bigint not null default 0 check (period_amount >= 0),   -- số trả mỗi kỳ (ngày hoặc tháng)
  due_day int check (due_day between 1 and 31),                         -- ngày trả trong tháng (lịch hằng tháng)
  note text not null default '',
  status text not null default 'open' check (status in ('open', 'closed')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.debt_entries (
  id uuid primary key default gen_random_uuid(),
  debt_id uuid not null references public.debt_accounts (id) on delete cascade,
  entry_date date not null,
  kind text not null check (kind in ('opening', 'charge', 'payment')),
  amount bigint not null check (amount > 0),
  note text not null default '',
  tx_id uuid references public.fin_transactions (id) on delete set null,  -- khoản chi trong sổ (nếu có)
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists debt_entries_debt_idx on public.debt_entries (debt_id);

alter table public.debt_accounts enable row level security;
alter table public.debt_entries enable row level security;
grant select, insert, update, delete on public.debt_accounts, public.debt_entries to authenticated;

drop policy if exists debt_accounts_select on public.debt_accounts;
drop policy if exists debt_accounts_write on public.debt_accounts;
create policy debt_accounts_select on public.debt_accounts for select
  using (public.has_perm('debt.view') or public.has_perm('debt.edit'));
create policy debt_accounts_write on public.debt_accounts for all
  using (public.has_perm('debt.edit')) with check (public.has_perm('debt.edit'));

drop policy if exists debt_entries_select on public.debt_entries;
drop policy if exists debt_entries_write on public.debt_entries;
create policy debt_entries_select on public.debt_entries for select
  using (public.has_perm('debt.view') or public.has_perm('debt.edit'));
create policy debt_entries_write on public.debt_entries for all
  using (public.has_perm('debt.edit')) with check (public.has_perm('debt.edit'));

notify pgrst, 'reload schema';
