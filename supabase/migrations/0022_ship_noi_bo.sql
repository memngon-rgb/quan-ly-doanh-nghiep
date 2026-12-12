-- =====================================================================
-- 0022_ship_noi_bo.sql  |  TÁCH SHIP NỘI BỘ: BẾP TỔNG - CỬA HÀNG VÀ CỬA HÀNG - CỬA HÀNG
-- Chỉ THÊM danh mục. Chạy lại nhiều lần vẫn an toàn.
-- "Vận chuyển nội bộ (... thuê xe, lái xe)" vẫn dùng cho tiền thuê xe, lái xe theo hợp đồng.
-- =====================================================================
insert into public.fin_categories (name, type, grp, pl_section, sort, code)
select v.name, 'expense', 'fixed', 'store', v.sort,
       'CH' || lpad((coalesce((select max((substring(code from '\d+$'))::int) from public.fin_categories where code ~ '^CH\d+$'), 0) + v.n)::text, 2, '0')
from (values
  ('Ship bếp tổng - cửa hàng',   129, 1),
  ('Ship cửa hàng - cửa hàng',   130, 2)
) as v(name, sort, n)
where not exists (select 1 from public.fin_categories c where c.name = v.name and c.type = 'expense');

notify pgrst, 'reload schema';
