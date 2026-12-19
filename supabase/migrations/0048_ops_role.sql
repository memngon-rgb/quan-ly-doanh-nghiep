-- Vai trò mới: Quản lý vận hành (QLVH) — quản các chi nhánh được gán.
-- Bước 1/2: chỉ thêm giá trị vào enum (Postgres bắt chạy riêng trước khi dùng).
-- Chạy file này xong mới chạy 0049_ops_role_perms.sql. Chạy lại an toàn.
alter type public.app_role add value if not exists 'ops';
