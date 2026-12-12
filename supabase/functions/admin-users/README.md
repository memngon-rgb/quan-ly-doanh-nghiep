# admin-users (tạo người dùng và đặt lại PIN)

Chỉ Chủ gọi được. Khóa quản trị do Supabase tự cấp cho hàm, không để trong web hay repo.

Triển khai một lần, chọn một cách:

**Cách 1, bằng giao diện Supabase:** Edge Functions → Deploy a new function → tên `admin-users` → dán nội dung `index.ts` → Deploy. Tắt tùy chọn "Verify JWT" cũng được vì hàm tự kiểm tra Chủ.

**Cách 2, bằng lệnh:**
```bash
supabase functions deploy admin-users --project-ref <mã dự án>
```

Yêu cầu mật khẩu của dự án: Authentication → Policies, độ dài tối thiểu phải là 6 và không bắt buộc chữ cái hay ký tự đặc biệt, nếu không PIN 6 số sẽ bị từ chối.
