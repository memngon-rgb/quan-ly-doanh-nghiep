-- =====================================================================
-- 0035_meter_history.sql  |  LỊCH SỬ SỬA CHỈ SỐ ĐIỆN NƯỚC
-- Chỉ THÊM cột, bảng, quyền và trigger. Chạy lại nhiều lần vẫn an toàn.
-- - Sửa chỉ số của ngày đã qua phải ghi lý do (chặn ở DB, không lách được từ web).
-- - Mỗi lần đổi số, bản cũ được giữ lại kèm ai sửa, lúc nào, lý do. Không ai sửa, xóa lịch sử từ web.
-- =====================================================================

alter table public.store_meter_readings add column if not exists edit_reason text not null default '';
alter table public.store_meter_readings add column if not exists updated_at timestamptz;

create table if not exists public.store_meter_history (
  id bigint generated always as identity primary key,
  reading_id uuid not null references public.store_meter_readings (id) on delete cascade,
  changed_at timestamptz not null default now(),
  changed_by uuid,
  changed_by_name text not null default '',
  reason text not null default '',
  before jsonb not null -- nguyên dòng chỉ số trước khi sửa
);
create index if not exists store_meter_history_reading_idx on public.store_meter_history (reading_id, changed_at);
alter table public.store_meter_history enable row level security;
revoke all on public.store_meter_history from anon, authenticated;
grant select on public.store_meter_history to authenticated;

drop policy if exists store_meter_history_select on public.store_meter_history;
create policy store_meter_history_select on public.store_meter_history for select
  using ((public.has_perm('store.utility') or public.has_perm('store.view'))
         and exists (select 1 from public.store_meter_readings r where r.id = reading_id and public.can_access_branch(r.branch_id)));

-- Trước khi sửa: ngày đã qua (giờ Việt Nam) thì bắt buộc có lý do
create or replace function public.guard_meter_edit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (old.electric, old.water, old.electric_photo, old.water_photo, old.note)
     is distinct from (new.electric, new.water, new.electric_photo, new.water_photo, new.note) then
    if old.read_date < (now() at time zone 'Asia/Ho_Chi_Minh')::date and btrim(coalesce(new.edit_reason, '')) = '' then
      raise exception 'Sửa chỉ số ngày đã qua phải ghi lý do';
    end if;
    new.updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists store_meter_edit_guard on public.store_meter_readings;
create trigger store_meter_edit_guard before update on public.store_meter_readings
  for each row execute function public.guard_meter_edit();

-- Sau khi sửa: lưu bản cũ vào lịch sử
create or replace function public.log_meter_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (old.electric, old.water, old.electric_photo, old.water_photo, old.note)
     is distinct from (new.electric, new.water, new.electric_photo, new.water_photo, new.note) then
    insert into public.store_meter_history (reading_id, changed_by, changed_by_name, reason, before)
    values (old.id, auth.uid(), coalesce((select full_name from public.profiles where id = auth.uid()), ''),
            btrim(coalesce(new.edit_reason, '')), to_jsonb(old));
  end if;
  return new;
end $$;
drop trigger if exists store_meter_history_log on public.store_meter_readings;
create trigger store_meter_history_log after update on public.store_meter_readings
  for each row execute function public.log_meter_change();

notify pgrst, 'reload schema';
