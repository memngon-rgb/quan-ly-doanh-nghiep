-- Thêm vai trò "MOD cửa hàng". Chạy file này TRƯỚC, bấm Run xong mới chạy file 0017.
-- (Postgres không cho dùng giá trị enum vừa thêm trong cùng một lần chạy.)
alter type public.app_role add value if not exists 'store_mod';
