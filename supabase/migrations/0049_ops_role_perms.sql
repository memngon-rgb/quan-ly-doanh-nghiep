-- Vai trò Quản lý vận hành (QLVH) — bước 2/2, chạy sau 0048_ops_role.sql. Chạy lại an toàn.
-- Toàn quyền như cửa hàng (nhập, sửa mọi mục Báo cáo cửa hàng) và thêm:
--   store.cash             xác nhận nộp tiền cho kế toán (Quỹ tiền mặt)
--   store.check            kiểm ca đã chốt
--   store.utility_compare  so sánh điện nước giữa các chi nhánh
--   store.overview         Tổng quan cửa hàng
-- Chi nhánh xem được vẫn theo phần gán chi nhánh ở Quản trị → Người dùng (tick cả hai chi nhánh).
insert into public.role_permissions (role, perm) values
  ('ops', 'store.shift'),
  ('ops', 'store.close'),
  ('ops', 'store.check'),
  ('ops', 'store.review'),
  ('ops', 'store.revenue'),
  ('ops', 'store.utility'),
  ('ops', 'store.utility_compare'),
  ('ops', 'store.cash'),
  ('ops', 'store.overview')
on conflict do nothing;

notify pgrst, 'reload schema';
