-- =====================================================================
-- 0036_cash_fund.sql  |  QUỸ TIỀN MẶT CỬA HÀNG VÀ PHIẾU NỘP TIỀN
-- Chỉ THÊM bảng và quyền. Chạy lại nhiều lần vẫn an toàn.
-- Tiền mặt sau khi chi nằm lại két cửa hàng. Đến lịch nộp (thứ 2 nộp T6–CN, thứ 6 nộp T2–T5),
-- cửa hàng lập phiếu nộp tiền: đếm số tờ từng mệnh giá, tổng phải khớp số phải nộp theo các ca đã chốt.
-- Quản lý vận hành nhận tiền rồi nộp ngân hàng hoặc đưa tạm ứng cho bếp tổng.
-- Quyền mới store.cash: quản lý vận hành xác nhận đã nhận tiền, ghi nơi tiền đi tiếp.
-- Thu ngân (store.close) xem quỹ và lập phiếu.
-- =====================================================================

insert into public.permissions (code, module, label) values
  ('store.cash', 'store', 'Quỹ tiền mặt: nhận tiền cửa hàng nộp, ghi nộp ngân hàng hoặc tạm ứng')
on conflict (code) do nothing;
insert into public.role_permissions (role, perm) values
  ('manager', 'store.cash')
on conflict do nothing;

create table if not exists public.store_cash_handovers (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id),
  slip_no text not null,                         -- số phiếu, vd 2612-03 (năm tháng - thứ tự trong tháng)
  handover_date date not null,                   -- ngày nộp
  period_from date not null,                     -- nộp doanh thu tiền mặt từ ngày
  period_to date not null,                       -- đến ngày
  expected bigint not null default 0,            -- số phải nộp tính từ các ca đã chốt (lúc lập phiếu)
  amount bigint not null default 0,              -- tổng tiền theo số tờ đã đếm
  denoms jsonb not null default '{}'::jsonb,     -- {"500000": 3, "200000": 5, ...} số tờ từng mệnh giá
  payer_name text not null default '',
  payer_phone text not null default '',
  payer_role text not null default '',
  receiver_name text not null default '',
  receiver_phone text not null default '',
  receiver_role text not null default '',
  content text not null default '',
  diff_reason text not null default '',          -- giải trình khi tổng đếm khác số phải nộp
  status text not null default 'counted' check (status in ('counted', 'received', 'cancelled')),
  destination text not null default '' check (destination in ('', 'bank', 'advance')),  -- nộp ngân hàng | tạm ứng bếp tổng
  dest_note text not null default '',            -- vd: người nhận tạm ứng, mã giao dịch ngân hàng
  received_by uuid,
  received_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch_id, slip_no),
  check (period_from <= period_to)
);
create index if not exists store_cash_handovers_branch_idx on public.store_cash_handovers (branch_id, period_to);
alter table public.store_cash_handovers enable row level security;
revoke all on public.store_cash_handovers from anon;
grant select, insert, update on public.store_cash_handovers to authenticated;

drop policy if exists store_cash_select on public.store_cash_handovers;
drop policy if exists store_cash_insert on public.store_cash_handovers;
drop policy if exists store_cash_update on public.store_cash_handovers;
create policy store_cash_select on public.store_cash_handovers for select
  using (public.can_access_branch(branch_id)
         and (public.has_perm('store.close') or public.has_perm('store.cash') or public.has_perm('store.view') or public.has_perm('finance.view')));
create policy store_cash_insert on public.store_cash_handovers for insert
  with check (public.can_access_branch(branch_id) and (public.has_perm('store.close') or public.has_perm('store.cash')));
-- Phiếu chưa nhận: cửa hàng còn sửa được. Đã nhận: chỉ quản lý vận hành (store.cash) hoặc finance.edit sửa.
create policy store_cash_update on public.store_cash_handovers for update
  using (public.can_access_branch(branch_id)
         and ((status = 'counted' and public.has_perm('store.close'))
              or public.has_perm('store.cash') or public.has_perm('finance.edit')))
  with check (public.can_access_branch(branch_id)
              and (public.has_perm('store.close') or public.has_perm('store.cash') or public.has_perm('finance.edit')));

notify pgrst, 'reload schema';
