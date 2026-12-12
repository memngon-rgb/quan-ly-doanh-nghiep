-- =====================================================================
-- 0023_ship_nha_an.sql  |  CHI PHÍ SHIP ĐƠN NHÃ AN (tách riêng khỏi ship hotline)
-- Chỉ THÊM danh mục. Chạy lại nhiều lần vẫn an toàn.
-- =====================================================================
insert into public.fin_categories (name, type, grp, pl_section, sort, code)
select 'Ship đơn Nhã An', 'expense', 'other', 'store', 137,
       'CH' || lpad((coalesce((select max((substring(code from '\d+$'))::int) from public.fin_categories where code ~ '^CH\d+$'), 0) + 1)::text, 2, '0')
where not exists (select 1 from public.fin_categories c where c.name = 'Ship đơn Nhã An' and c.type = 'expense');

notify pgrst, 'reload schema';
