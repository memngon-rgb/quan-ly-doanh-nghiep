-- =====================================================================
-- 0014_uncategorized.sql  |  DANH MỤC "CHƯA PHÂN LOẠI" ĐỂ GOM CÁC KHOẢN CHƯA RÕ
-- Chỉ THÊM danh mục. Chạy lại nhiều lần vẫn an toàn.
-- =====================================================================
insert into public.fin_categories (name, type, grp, pl_section, sort, code)
select v.name, v.type, 'other', 'other', v.sort, v.code
from (values
  ('Chưa phân loại (chi)', 'expense', 998, 'KH98'),
  ('Chưa phân loại (thu)', 'income',  999, 'KH99')
) as v(name, type, sort, code)
where not exists (select 1 from public.fin_categories c where c.name = v.name and c.type = v.type)
  and not exists (select 1 from public.fin_categories c where c.code = v.code);

notify pgrst, 'reload schema';
