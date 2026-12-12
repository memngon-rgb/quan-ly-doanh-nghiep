-- =====================================================================
-- 0034_shift_history_cashier.sql  |  THU NGÂN CŨNG XEM ĐƯỢC LỊCH SỬ SỬA CA
-- Chỉ đổi quyền ĐỌC (thêm store.close) của cửa hàng mình. Vẫn không ai sửa, xóa được lịch sử từ web.
-- Chạy lại nhiều lần vẫn an toàn.
-- =====================================================================

drop policy if exists fin_shift_history_select on public.fin_shift_close_history;
create policy fin_shift_history_select on public.fin_shift_close_history for select
  using ((public.has_perm('store.close') or public.has_perm('store.check') or public.has_perm('finance.view'))
         and exists (select 1 from public.fin_shift_closes s where s.id = shift_id and public.can_access_branch(s.branch_id)));

notify pgrst, 'reload schema';
