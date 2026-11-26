-- =====================================================================
-- 0011_pl_categories.sql  |  DANH MỤC CHI THEO KHUNG BÁO CÁO P&L
-- Chỉ THÊM cột và THÊM danh mục. Không xóa, không đổi tên danh mục đang dùng.
-- Chạy lại nhiều lần vẫn an toàn.
-- =====================================================================

-- 1) Mục của báo cáo P&L mà danh mục thuộc về (nhóm cũ "grp" giữ nguyên để các màn hình cũ vẫn chạy)
alter table public.fin_categories add column if not exists pl_section text not null default '';
-- Các mục: revenue, other_income, deduct, cogs_nvl, cogs_supplies, kitchen, store, office, invest, debt, other

-- 2) Gán mục cho các danh mục đã có
update public.fin_categories set pl_section = case name
  when 'Thu tiền mặt cửa hàng'      then 'revenue'
  when 'Thu khác'                   then 'other_income'
  when 'Nguyên vật liệu'            then 'cogs_nvl'
  when 'Đi chợ hằng ngày'           then 'cogs_nvl'
  when 'Lương nhân viên'            then 'store'
  when 'Thuê mặt bằng'              then 'store'
  when 'Điện'                       then 'store'
  when 'Nước'                       then 'store'
  when 'Internet, phần mềm'         then 'store'
  when 'Marketing'                  then 'office'
  when 'Chạy quảng cáo nền tảng'    then 'office'
  when 'Sửa chữa, bảo trì'          then 'invest'
  when 'Khoản nền tảng trừ khác'    then 'deduct'
  when 'Phí nền tảng khác'          then 'deduct'
  when 'Trả vay Grab'               then 'debt'
  when 'Chi khác'                   then 'other'
  else pl_section end
where pl_section = '';

-- 3) Thêm các danh mục chi còn thiếu (chỉ thêm khi chưa có tên đó)
insert into public.fin_categories (name, type, grp, pl_section, sort)
select v.name, 'expense', v.grp, v.sec, v.sort
from (values
  -- Giá vốn
  ('Vật tư tiêu hao (bao bì, túi, giấy, ca đong)', 'cogs',    'cogs_supplies', 25),
  -- Chi phí bếp, kho trung tâm
  ('Bếp: thuê mặt bằng',                           'fixed',   'kitchen', 110),
  ('Bếp: điện, nước, wifi, rác',                   'fixed',   'kitchen', 111),
  ('Thuê kho lạnh',                                'fixed',   'kitchen', 112),
  ('Bếp: lương nhân sự',                           'payroll', 'kitchen', 113),
  ('Bếp: lương thời vụ',                           'payroll', 'kitchen', 114),
  ('Bếp: lương bảo vệ',                            'payroll', 'kitchen', 115),
  -- Vận hành cửa hàng
  ('Phí dịch vụ tòa nhà',                          'fixed',   'store', 120),
  ('Rác',                                          'fixed',   'store', 121),
  ('Thuê máy rửa chén',                            'fixed',   'store', 122),
  ('Điện thoại',                                   'fixed',   'store', 123),
  ('Lương thời vụ, tiệc',                          'payroll', 'store', 124),
  ('Lương bảo vệ, gửi xe',                         'payroll', 'store', 125),
  ('Hóa phẩm, CCDC, văn phòng phẩm',               'other',   'store', 126),
  ('Ship, vận chuyển',                             'other',   'store', 127),
  ('Thuê xe, lái xe',                              'fixed',   'store', 128),
  ('Hoàn tiền cho khách',                          'other',   'store', 129),
  ('Phí ngân hàng',                                'other',   'store', 130),
  ('Gửi xe',                                       'other',   'store', 131),
  ('In ấn',                                        'other',   'store', 132),
  ('Diệt chuột, vệ sinh',                          'other',   'store', 133),
  ('Nước uống, đồ cúng, test món',                 'other',   'store', 134),
  -- Văn phòng
  ('Lương văn phòng',                              'payroll', 'office', 140),
  ('BHXH công ty',                                 'payroll', 'office', 141),
  ('Phần mềm (kho, nhân sự, kế toán)',             'fixed',   'office', 142),
  ('Sự kiện, booking, quà tặng',                   'other',   'office', 143),
  ('Đối tác, công tác phí',                        'other',   'office', 144),
  -- Đầu tư, sửa chữa
  ('Đầu tư, mua mới CCDC, TSCĐ',                   'other',   'invest', 150),
  ('Giấy phép ATVSTP, khóa học',                   'other',   'invest', 151),
  -- Nợ
  ('Trả vay ngân hàng',                            'other',   'debt', 160),
  ('Trả nợ cá nhân',                               'other',   'debt', 161),
  ('Trả thuế',                                     'other',   'debt', 162),
  -- Khác
  ('Đặt cọc, hoàn cọc',                            'other',   'other', 170)
) as v(name, grp, sec, sort)
where not exists (select 1 from public.fin_categories c where c.name = v.name and c.type = 'expense');

notify pgrst, 'reload schema';
