-- =====================================================================
-- 0015_nha_an.sql  |  DANH MỤC THU: DOANH THU BÁN CHO NHÃ AN
-- Chỉ THÊM danh mục. Chạy lại nhiều lần vẫn an toàn.
-- =====================================================================
insert into public.fin_categories (name, type, grp, pl_section, sort, code)
select 'Thu bán hàng Nhã An', 'income', 'revenue', 'revenue', 17,
       'THU' || lpad((coalesce((select max((substring(code from '\d+$'))::int) from public.fin_categories where code ~ '^THU\d+$'), 0) + 1)::text, 2, '0')
where not exists (select 1 from public.fin_categories c where c.name = 'Thu bán hàng Nhã An' and c.type = 'income');

notify pgrst, 'reload schema';
