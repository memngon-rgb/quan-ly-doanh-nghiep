-- =====================================================================
-- 0043_cash_history.sql  |  PHIẾU NỘP TIỀN: LỊCH SỬ ĐIỀU CHỈNH + CHỦ XOÁ ĐƯỢC MỌI PHIẾU
-- Chỉ THÊM. Chạy lại nhiều lần vẫn an toàn. Không cần chạy 0041 trước (xoá đi qua hàm ở đây).
-- - Mỗi lần lập / sửa / bàn giao / nộp / xoá phiếu đều ghi một dòng lịch sử (tự động, không ai sửa được).
-- - Xoá phiếu: gọi hàm delete_cash_handover(id, lý do), bắt buộc ghi lý do.
--     Chủ (owner): xoá được phiếu ở mọi trạng thái (kể cả đã bàn giao, đã nộp).
--     Thu ngân / QLVH / kế toán sửa được: chỉ xoá phiếu chưa bàn giao (counted).
-- =====================================================================

create table if not exists public.store_cash_history (
  id bigint generated always as identity primary key,
  handover_id uuid not null,                     -- không gắn khoá ngoại: phiếu xoá rồi vẫn giữ lịch sử
  branch_id uuid not null references public.branches (id),
  slip_no text not null default '',
  action text not null check (action in ('create', 'edit', 'hand', 'receive', 'delete')),
  changed_at timestamptz not null default now(),
  changed_by uuid,
  changed_by_name text not null default '',
  reason text not null default '',
  before jsonb,                                  -- nguyên phiếu trước khi đổi (null khi lập mới)
  after jsonb                                    -- nguyên phiếu sau khi đổi (null khi xoá)
);
create index if not exists store_cash_history_branch_idx on public.store_cash_history (branch_id, changed_at);
alter table public.store_cash_history enable row level security;
revoke all on public.store_cash_history from anon, authenticated;
grant select on public.store_cash_history to authenticated;

drop policy if exists store_cash_history_select on public.store_cash_history;
create policy store_cash_history_select on public.store_cash_history for select
  using (public.can_access_branch(branch_id)
         and (public.has_perm('store.close') or public.has_perm('store.cash') or public.has_perm('store.view') or public.has_perm('finance.view')));

-- Ghi lịch sử khi lập và khi sửa phiếu
create or replace function public.log_cash_handover()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  act text;
  who text := coalesce((select full_name from public.profiles where id = auth.uid()), '');
begin
  if tg_op = 'INSERT' then
    insert into public.store_cash_history (handover_id, branch_id, slip_no, action, changed_by, changed_by_name, after)
    values (new.id, new.branch_id, new.slip_no, 'create', auth.uid(), who, to_jsonb(new));
    return new;
  end if;
  if (to_jsonb(old) - 'updated_at') = (to_jsonb(new) - 'updated_at') then return new; end if;
  act := case
    when new.status = 'handed' and old.status is distinct from 'handed' then 'hand'
    when new.status = 'received' and old.status is distinct from 'received' then 'receive'
    else 'edit' end;
  insert into public.store_cash_history (handover_id, branch_id, slip_no, action, changed_by, changed_by_name, before, after)
  values (new.id, new.branch_id, new.slip_no, act, auth.uid(), who, to_jsonb(old), to_jsonb(new));
  return new;
end $$;
drop trigger if exists store_cash_history_log on public.store_cash_handovers;
create trigger store_cash_history_log after insert or update on public.store_cash_handovers
  for each row execute function public.log_cash_handover();

-- Xoá phiếu kèm lý do (ghi lịch sử trước rồi mới xoá)
create or replace function public.delete_cash_handover(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  h public.store_cash_handovers;
begin
  select * into h from public.store_cash_handovers where id = p_id;
  if not found then raise exception 'Không tìm thấy phiếu'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Xoá phiếu phải ghi lý do'; end if;
  if not public.can_access_branch(h.branch_id) then raise exception 'Không có quyền với cửa hàng này'; end if;
  if not (public.is_owner()
          or (h.status = 'counted'
              and (public.has_perm('store.close') or public.has_perm('store.cash') or public.has_perm('finance.edit')))) then
    raise exception 'Phiếu đã bàn giao chỉ tài khoản Chủ mới xoá được';
  end if;
  insert into public.store_cash_history (handover_id, branch_id, slip_no, action, changed_by, changed_by_name, reason, before)
  values (h.id, h.branch_id, h.slip_no, 'delete', auth.uid(),
          coalesce((select full_name from public.profiles where id = auth.uid()), ''), btrim(p_reason), to_jsonb(h));
  delete from public.store_cash_handovers where id = p_id;
end $$;
revoke all on function public.delete_cash_handover(uuid, text) from public, anon;
grant execute on function public.delete_cash_handover(uuid, text) to authenticated;

notify pgrst, 'reload schema';
