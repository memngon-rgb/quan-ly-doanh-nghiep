-- =====================================================================
-- 0024_chi_phi_su_kien.sql  |  GOM CHI PHÍ SỰ KIỆN VÀO MỘT DANH MỤC
-- Đổi tên SK01 "Ship sự kiện" để chứa cả ship, mua đồ, vật phẩm cho sự kiện.
-- Chạy lại nhiều lần vẫn an toàn.
-- =====================================================================
update public.fin_categories
   set name = 'Chi phí sự kiện (ship, mua đồ, vật phẩm)'
 where code = 'SK01' and type = 'expense';

notify pgrst, 'reload schema';
