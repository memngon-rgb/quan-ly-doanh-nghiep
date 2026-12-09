-- =====================================================================
-- 0020_bep_mem.sql  |  DANH MỤC THU: DOANH THU BÁN HÀNG TỪ BẾP MỀM
-- Bán nguyên liệu đóng gói (chả mỡ, chả cốm, đậu xanh...) từ Bếp Mềm; doanh thu về Mềm.
-- Chỉ THÊM danh mục. Chạy lại nhiều lần vẫn an toàn.
-- =====================================================================
insert into public.fin_categories (name, type, grp, pl_section, sort, code)
select 'Thu bán hàng Bếp Mềm', 'income', 'revenue', 'revenue', 18,
       'THU' || lpad((coalesce((select max((substring(code from '\d+$'))::int) from public.fin_categories where code ~ '^THU\d+$'), 0) + 1)::text, 2, '0')
where not exists (select 1 from public.fin_categories c where c.name = 'Thu bán hàng Bếp Mềm' and c.type = 'income');

notify pgrst, 'reload schema';
