# Mềm Zalo worker — Chăm sóc khách hàng qua nhóm Zalo

Chương trình nhỏ chạy **24/7** trên một máy luôn bật (máy tính ở tiệm, mini PC hoặc VPS ở Việt Nam).
Nó đăng nhập **Zalo cá nhân** của bạn bằng mã QR (giống Zalo Web), rồi:

1. Lấy **tên** mọi nhóm bạn đang tham gia và đưa lên web (Marketing → Chăm sóc khách hàng → Nhóm).
2. Chỉ **đọc tin** của các nhóm bạn tích chọn trên web. Khi bạn vừa chọn một nhóm, nó đọc lại khoảng 50 tin gần nhất.
3. Đo xem khách nhắn bao lâu thì có người trả lời, và nhóm nào khách đang phải chờ.
4. Mỗi tối (mặc định 21h) nhờ AI tổng hợp từng nhóm: tóm tắt, vấn đề, việc đã làm, việc chưa làm, khách có vui không.
   Ngày hôm sau, việc nào đã làm xong thì AI tự đánh dấu xong.

Chương trình **không bao giờ gửi tin** thay bạn, chỉ đọc. Số điện thoại trong tin được che trước khi đưa lên web.

```
Zalo (điện thoại của bạn) ──QR──► zalo-worker (máy ở tiệm) ──► Supabase ──► web Mềm Workspace
                                        │
                                        └── Claude AI (tổng hợp mỗi tối)
```

## Cài lần đầu (khoảng 15 phút)

1. **Tạo bảng**: Supabase → SQL Editor → dán file `supabase/migrations/0055_cs_zalo.sql` → Run.
2. **Cài Node.js 20 trở lên** trên máy sẽ chạy (https://nodejs.org, bản LTS).
3. Tải thư mục `zalo-worker` về máy đó, mở Terminal (Windows: PowerShell) trong thư mục, chạy:
   ```bash
   npm install
   ```
4. Sao chép `.env.example` thành `.env`, điền:
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`: Supabase → Project Settings → API (khoá **service_role**, giữ bí mật).
   - `ANTHROPIC_API_KEY`: tạo ở https://platform.claude.com → API keys. Để trống thì vẫn đọc tin và đo thời gian trả lời, chỉ không có tóm tắt AI.
5. Chạy:
   ```bash
   npm start
   ```
6. Mở web → Marketing → **Chăm sóc khách hàng**. Thẻ Zalo hiện **mã QR** → mở Zalo trên điện thoại → quét → bấm Đăng nhập.
   (Hoặc mở file `qr.png` trong thư mục.) Phiên đăng nhập lưu trong `session.json` **trên máy này**, lần sau tự đăng nhập, không cần quét lại.
7. Vào tab **Nhóm**, tích các nhóm khách hàng cần chăm sóc.
8. Vào tab **Nhân viên**, tích những người là nhân viên Mềm (để biết tin nào là "đã trả lời khách").

## Cho chạy luôn, tự bật lại khi máy khởi động lại

```bash
npm install -g pm2
pm2 start npm --name mem-zalo -- start
pm2 save
pm2 startup
```
Xem log: `pm2 logs mem-zalo`. Tắt: `pm2 stop mem-zalo`.

## Chi phí

- Máy: dùng máy sẵn có ở tiệm = 0đ; hoặc VPS Việt Nam khoảng 100–150 nghìn/tháng.
- AI: mặc định `claude-haiku-5-5` (rẻ nhất: 0,1 USD / 1 triệu token đọc, 0,5 USD / 1 triệu token viết).
  Ví dụ 20 nhóm × 100 tin/ngày ≈ 1–2 triệu token/tháng ≈ dưới 0,5 USD/tháng (khoảng 10 nghìn đồng).
  Muốn tóm tắt kỹ hơn: đổi `ZALO_AI_MODEL=claude-sonnet-5-6` (~20 lần đắt hơn) hoặc `claude-opus-5-6` (~40 lần).

## Rủi ro cần biết (đọc kỹ)

- Zalo **không có API chính thức** cho tài khoản cá nhân. Chương trình dùng thư viện mã nguồn mở `zca-js`,
  đăng nhập giống Zalo Web. Đây cũng là cách các đơn vị khác đang làm. Việc này trái điều khoản của Zalo, nên Zalo **có thể** yêu cầu đăng nhập lại, giới hạn hoặc khoá tài khoản.
  Để giảm rủi ro: chạy trên máy/IP **ở Việt Nam**, chỉ đọc (chương trình không gửi tin), không chạy nhiều phiên cùng lúc.
- Mỗi tài khoản chỉ giữ được **một phiên Zalo Web**. Nếu bạn mở Zalo Web trên trình duyệt, chương trình sẽ bị ngắt;
  nó tự kết nối lại sau 1 phút, nếu không được thì web hiện QR để quét lại. Zalo trên điện thoại và Zalo PC vẫn dùng bình thường.
- Lúc chương trình tắt thì tin mới không được ghi; khi bật lại chỉ đọc bù được khoảng 50 tin gần nhất mỗi nhóm.
- Khuyên dùng: tạo **một tài khoản Zalo riêng cho CSKH của tiệm** và thêm vào các nhóm khách. Như vậy nếu bị khoá thì không mất Zalo cá nhân.

## Lệnh khác

- Tổng hợp tay một ngày: `npm run summary -- 2026-12-25` (hoặc bấm "Tổng hợp lại" trên web).
- Kiểm thử: `npm test`.
