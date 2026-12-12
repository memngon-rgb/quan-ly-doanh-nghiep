-- Vai trò "Nhân viên" (thu ngân cửa hàng) không dùng Sổ thu chi: chỉ Sổ thu ngân và Đánh giá food app.
-- Phiếu chi tiền mặt của ca vẫn được Sổ thu ngân tự ghi vào Thu chi (hàm sync_shift_close).
-- Chạy lại nhiều lần vẫn an toàn. Muốn trả lại quyền:
--   insert into public.role_permissions (role, perm) values ('staff', 'finance.write') on conflict do nothing;
delete from public.role_permissions where role = 'staff' and perm = 'finance.write';
