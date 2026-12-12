-- =====================================================================
-- 0037_cash_handed.sql  |  PHIẾU NỘP TIỀN: THÊM BƯỚC "ĐÃ BÀN GIAO"
-- Chỉ THÊM. Chạy lại nhiều lần vẫn an toàn.
-- Luồng: thu ngân lập phiếu (counted) → xác nhận bàn giao tiền cho quản lý vận hành (handed)
--        → quản lý vận hành (store.cash) xác nhận đã nộp ngân hàng / tạm ứng bếp tổng, ghi mã giao dịch (received).
-- =====================================================================

alter table public.store_cash_handovers add column if not exists handed_by uuid;
alter table public.store_cash_handovers add column if not exists handed_at timestamptz;

alter table public.store_cash_handovers drop constraint if exists store_cash_handovers_status_check;
alter table public.store_cash_handovers add constraint store_cash_handovers_status_check
  check (status in ('counted', 'handed', 'received', 'cancelled'));

-- Thu ngân chỉ sửa phiếu chưa bàn giao và chỉ chuyển được sang "đã bàn giao".
-- Bước "đã nộp" (received) chỉ quản lý vận hành (store.cash) hoặc finance.edit.
drop policy if exists store_cash_update on public.store_cash_handovers;
create policy store_cash_update on public.store_cash_handovers for update
  using (public.can_access_branch(branch_id)
         and ((status = 'counted' and public.has_perm('store.close'))
              or public.has_perm('store.cash') or public.has_perm('finance.edit')))
  with check (public.can_access_branch(branch_id)
              and ((status in ('counted', 'handed') and public.has_perm('store.close'))
                   or public.has_perm('store.cash') or public.has_perm('finance.edit')));

notify pgrst, 'reload schema';
