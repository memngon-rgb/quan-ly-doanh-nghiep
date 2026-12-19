-- =====================================================================
-- 0051_pnl_docs.sql  |  P&L QUẢN TRỊ: LƯU BẢN THỰC TẾ ĐÃ CHỐT VÀ THÔNG SỐ FORECAST
-- kind = 'actual'  : số P&L tháng đã chốt (nhập từ form Google Sheets), status 'locked' thì không sửa được
-- kind = 'drivers' : thông số dự báo / chi phí cố định tháng (bản nháp, chỉnh nhiều lần)
-- Chỉ thêm, chạy lại an toàn.
-- =====================================================================
create table if not exists public.pnl_docs (
  period     text not null check (period ~ '^\d{4}-\d{2}$'),
  kind       text not null check (kind in ('actual', 'drivers')),
  status     text not null default 'draft' check (status in ('draft', 'locked')),
  data       jsonb not null,
  source     text not null default '',
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (period, kind)
);

create or replace function public.pnl_docs_touch() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.status = 'locked' then
    raise exception 'P&L tháng % đã chốt, không sửa được', old.period;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists pnl_docs_touch on public.pnl_docs;
create trigger pnl_docs_touch before insert or update on public.pnl_docs for each row execute function public.pnl_docs_touch();

alter table public.pnl_docs enable row level security;
drop policy if exists pnl_docs_select on public.pnl_docs;
create policy pnl_docs_select on public.pnl_docs for select using (public.has_perm('finance.report'));
drop policy if exists pnl_docs_insert on public.pnl_docs;
create policy pnl_docs_insert on public.pnl_docs for insert with check (public.has_perm('finance.settings'));
drop policy if exists pnl_docs_update on public.pnl_docs;
create policy pnl_docs_update on public.pnl_docs for update using (public.has_perm('finance.settings') and status <> 'locked');
drop policy if exists pnl_docs_delete on public.pnl_docs;
create policy pnl_docs_delete on public.pnl_docs for delete using (public.is_owner() and status <> 'locked');
grant select, insert, update, delete on public.pnl_docs to authenticated;

notify pgrst, 'reload schema';
