-- =====================================================================
-- 0041_cash_delete.sql  |  PHIẾU NỘP TIỀN: CHO XOÁ PHIẾU CHƯA BÀN GIAO
-- Chỉ THÊM. Chạy lại nhiều lần vẫn an toàn.
-- Chỉ xoá được phiếu còn ở trạng thái 'counted' (chưa bấm Xác nhận bàn giao).
-- Phiếu đã bàn giao / đã nộp thì không ai xoá được, kể cả quản lý.
-- =====================================================================

grant delete on public.store_cash_handovers to authenticated;

drop policy if exists store_cash_delete on public.store_cash_handovers;
create policy store_cash_delete on public.store_cash_handovers for delete
  using (public.can_access_branch(branch_id)
         and status = 'counted'
         and (public.has_perm('store.close') or public.has_perm('store.cash') or public.has_perm('finance.edit')));

notify pgrst, 'reload schema';
