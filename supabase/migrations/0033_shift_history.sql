-- =====================================================================
-- 0033_shift_history.sql  |  LỊCH SỬ SỬA CA
-- Chỉ THÊM bảng, quyền và trigger. Chạy lại nhiều lần vẫn an toàn.
-- Mỗi lần một ca đã chốt bị đổi số, bản cũ được giữ lại (ai sửa, lúc nào).
-- Chỉ người kiểm ca (store.check) hoặc xem tài chính (finance.view) đọc được; không ai sửa, xóa từ web.
-- =====================================================================

create table if not exists public.fin_shift_close_history (
  id bigint generated always as identity primary key,
  shift_id uuid not null references public.fin_shift_closes (id) on delete cascade,
  changed_at timestamptz not null default now(),
  changed_by uuid,
  changed_by_name text not null default '',
  before jsonb not null -- nguyên dòng ca trước khi sửa
);
create index if not exists fin_shift_history_shift_idx on public.fin_shift_close_history (shift_id, changed_at);
alter table public.fin_shift_close_history enable row level security;
revoke all on public.fin_shift_close_history from anon, authenticated;
grant select on public.fin_shift_close_history to authenticated;

drop policy if exists fin_shift_history_select on public.fin_shift_close_history;
create policy fin_shift_history_select on public.fin_shift_close_history for select
  using ((public.has_perm('store.check') or public.has_perm('finance.view'))
         and exists (select 1 from public.fin_shift_closes s where s.id = shift_id and public.can_access_branch(s.branch_id)));

create or replace function public.log_shift_close_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (old.lines, old.sales, old.cash_count, old.open_float, old.expenses, old.other_income, old.cancels, old.note)
     is distinct from
     (new.lines, new.sales, new.cash_count, new.open_float, new.expenses, new.other_income, new.cancels, new.note) then
    insert into public.fin_shift_close_history (shift_id, changed_by, changed_by_name, before)
    values (old.id, auth.uid(), coalesce((select full_name from public.profiles where id = auth.uid()), ''), to_jsonb(old));
  end if;
  return new;
end $$;
drop trigger if exists fin_shift_history_log on public.fin_shift_closes;
create trigger fin_shift_history_log after update on public.fin_shift_closes
  for each row execute function public.log_shift_close_change();

-- Dấu "Đã kiểm" chỉ người có quyền kiểm ca mới đặt hoặc gỡ được
create or replace function public.guard_shift_check()
returns trigger language plpgsql security definer set search_path = public as $$
declare changed boolean;
begin
  if tg_op = 'INSERT' then
    changed := new.checked_at is not null or new.checked_by is not null or new.check_note <> '';
  else
    changed := (old.checked_at, old.checked_by, old.check_note) is distinct from (new.checked_at, new.checked_by, new.check_note);
  end if;
  if changed and auth.uid() is not null and not public.has_perm('store.check') then
    raise exception 'Bạn không có quyền kiểm ca';
  end if;
  return new;
end $$;
drop trigger if exists fin_shift_check_guard on public.fin_shift_closes;
create trigger fin_shift_check_guard before insert or update on public.fin_shift_closes
  for each row execute function public.guard_shift_check();

notify pgrst, 'reload schema';
