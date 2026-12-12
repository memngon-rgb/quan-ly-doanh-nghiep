-- =====================================================================
-- 0028_store_cash_entry.sql  |  CỬA HÀNG TỰ GHI CHI TIỀN MẶT VÀ THU KHÁC BẰNG TIỀN MẶT
-- Người có quyền "Số thực nhận" (store.revenue) được THÊM khoản TIỀN MẶT nhập tay của chi nhánh mình
-- (chi mua lẻ, thu đền bù, bán dầu...). Không sửa, không xóa được; không thêm được khoản chuyển khoản.
-- Chỉ đổi chính sách thêm dòng; chạy lại nhiều lần vẫn an toàn.
-- =====================================================================
drop policy if exists fin_tx_insert on public.fin_transactions;
create policy fin_tx_insert on public.fin_transactions for insert
  with check (public.can_access_branch(branch_id)
              and created_by = auth.uid()
              and (public.has_perm('finance.write')
                   or (public.has_perm('store.revenue') and method = 'cash' and source = 'manual')));

notify pgrst, 'reload schema';
