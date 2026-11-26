-- =====================================================================
-- 0012_ship_categories.sql  |  TÁCH CHI PHÍ SHIP VÀ VẬN CHUYỂN
-- Chỉ thêm danh mục và đổi tên một danh mục mới tạo ở 0011. Chạy lại nhiều lần vẫn an toàn.
-- =====================================================================

-- "Thuê xe, lái xe" gộp với ship hàng giữa bếp tổng và cửa hàng
update public.fin_categories
   set name = 'Vận chuyển nội bộ (bếp - cửa hàng, thuê xe, lái xe)'
 where name = 'Thuê xe, lái xe' and type = 'expense';

-- Nếu đã lỡ chạy bản cũ (xếp ship hotline vào "chi hộ"), đổi lại thành chi phí ship hàng cho khách
update public.fin_categories
   set name = 'Ship hàng cho khách (hotline)', grp = 'other', pl_section = 'store'
 where name = 'Ship đơn hotline (chi hộ, đã thu của khách)' and type = 'expense';

insert into public.fin_categories (name, type, grp, pl_section, sort)
select v.name, 'expense', v.grp, v.sec, v.sort
from (values
  ('Vận chuyển nội bộ (bếp - cửa hàng, thuê xe, lái xe)', 'fixed', 'store',       128),
  ('Ship nguyên vật liệu từ NCC',                         'cogs',  'cogs_nvl',    26),
  ('Ship sự kiện',                                        'other', 'event',       135),
  ('Ship hàng cho khách (hotline)', 'other', 'store', 136)
) as v(name, grp, sec, sort)
where not exists (select 1 from public.fin_categories c where c.name = v.name and c.type = 'expense');

-- Danh mục "Ship, vận chuyển" còn lại dùng cho các khoản ship khác (giữa các cửa hàng, tài liệu...)
notify pgrst, 'reload schema';
