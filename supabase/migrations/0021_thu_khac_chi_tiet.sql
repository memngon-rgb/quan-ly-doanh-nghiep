-- =====================================================================
-- 0021_thu_khac_chi_tiet.sql  |  TÁCH "THU KHÁC" THÀNH CÁC DANH MỤC NHỎ
-- Các khoản này thuộc mục "Thu khác" của P&L, KHÔNG phải doanh thu bán hàng.
-- Chỉ THÊM danh mục. Chạy lại nhiều lần vẫn an toàn.
-- =====================================================================
insert into public.fin_categories (name, type, grp, pl_section, sort, code)
select v.name, 'income', 'other', 'other_income', v.sort,
       'THU' || lpad((coalesce((select max((substring(code from '\d+$'))::int) from public.fin_categories where code ~ '^THU\d+$'), 0) + v.n)::text, 2, '0')
from (values
  ('Thu lãi tài khoản ngân hàng',              23, 1),
  ('Thu hoàn chi (chi nhầm, chi sai, thu lại)', 24, 2),
  ('Thu bồi thường dụng cụ (nhân viên làm vỡ)', 25, 3)
) as v(name, sort, n)
where not exists (select 1 from public.fin_categories c where c.name = v.name and c.type = 'income');

notify pgrst, 'reload schema';
