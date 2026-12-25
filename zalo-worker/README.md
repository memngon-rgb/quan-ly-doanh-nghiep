# Mềm Zalo worker — Chăm sóc khách hàng qua nhóm Zalo

Chương trình nhỏ chạy **24/7** trên một máy luôn bật (máy tính ở tiệm, mini PC hoặc VPS ở Việt Nam).
Nó đăng nhập **Zalo cá nhân** của bạn bằng mã QR (giống Zalo Web), rồi:

1. Lấy **tên** mọi nhóm bạn đang tham gia và đưa lên web (Marketing → Chăm sóc khách hàng → Nhóm).
2. Chỉ **đọc tin** của các nhóm bạn tích chọn trên web. Khi bạn vừa chọn một nhóm, nó đọc lại tin 7 ngày gần nhất (tối đa 300 tin).
3. Đo xem khách nhắn bao lâu thì có người trả lời, và nhóm nào khách đang phải chờ.
4. Mỗi sáng khoảng 5h45, một **lịch chạy Claude Code** (tính vào gói Claude đã mua, **không tốn thêm tiền**) đọc tin nhắn ngày hôm qua và tổng hợp từng nhóm: tóm tắt, vấn đề, việc đã làm, việc chưa làm, khách có vui không.
   Việc nào đã làm xong thì AI tự đánh dấu xong. Cách làm ghi ở `tools/HUONG_DAN_AI.md`.

Chương trình **không bao giờ gửi tin** thay bạn, chỉ đọc. Số điện thoại trong tin được che trước khi đưa lên web.

```
Zalo (điện thoại của bạn) ──QR──► zalo-worker (máy ở tiệm) ──► Supabase ──► web Mềm Workspace
                                        │
                                                          ▲
                                      lịch Claude Code mỗi sáng (gói Claude) ─┘ tổng hợp
```

## Cài nhanh trên Windows (1 lệnh)

Mở **PowerShell** (bấm nút Windows, gõ `powershell`, Enter), dán dòng dưới rồi Enter:
```powershell
irm https://raw.githubusercontent.com/memngon-rgb/quan-ly-doanh-nghiep/claude/tender-sagan-kjqkbj/zalo-worker/cai-dat-windows.ps1 | iex
```
Lệnh tự cài Node.js, tải chương trình vào `Documents\mem\zalo-worker`, hỏi khoá service_role (dán vào cửa sổ, không gửi đi đâu), cho chạy 24/7, rồi mở web để quét QR.

## Cài lần đầu bằng tay (khoảng 15 phút)

1. **Tạo bảng**: Supabase → SQL Editor → dán file `supabase/migrations/0055_cs_zalo.sql` → Run.
2. **Cài Node.js 20 trở lên** trên máy sẽ chạy (https://nodejs.org, bản LTS).
3. Tải thư mục `zalo-worker` về máy đó, mở Terminal (Windows: PowerShell) trong thư mục, chạy:
   ```bash
   npm install
   ```
4. Sao chép `.env.example` thành `.env`, điền:
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`: Supabase → Project Settings → API (khoá **service_role**, giữ bí mật).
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

- Máy chạy: dùng máy sẵn có ở tiệm thì 0đ; thuê VPS Việt Nam khoảng 100–150 nghìn/tháng.
- AI: **0đ thêm**. Bản tổng hợp chạy bằng lịch Claude Code trong gói Claude đã mua, có tính vào giới hạn lượt dùng của gói (mỗi ngày một lần, rất ít).
  Hôm nào gói đã hết lượt thì bản tổng hợp sẽ trễ đến khi được dùng lại; phần đo thời gian trả lời vẫn chạy bình thường.

## Rủi ro cần biết (đọc kỹ)

- Zalo **không có API chính thức** cho tài khoản cá nhân. Chương trình dùng thư viện mã nguồn mở `zca-js`,
  đăng nhập giống Zalo Web. Đây cũng là cách các đơn vị khác đang làm. Việc này trái điều khoản của Zalo, nên Zalo **có thể** yêu cầu đăng nhập lại, giới hạn hoặc khoá tài khoản.
  Để giảm rủi ro: chạy trên máy/IP **ở Việt Nam**, chỉ đọc (chương trình không gửi tin), không chạy nhiều phiên cùng lúc.
- Mỗi tài khoản chỉ giữ được **một phiên Zalo Web**. Nếu bạn mở Zalo Web trên trình duyệt, chương trình sẽ bị ngắt;
  nó tự kết nối lại sau 1 phút, nếu không được thì web hiện QR để quét lại. Zalo trên điện thoại và Zalo PC vẫn dùng bình thường.
- Lúc chương trình tắt thì tin mới không được ghi; khi bật lại, nhóm nào mới chọn thì đọc bù được tin 7 ngày gần nhất.
- Khuyên dùng: tạo **một tài khoản Zalo riêng cho CSKH của tiệm** và thêm vào các nhóm khách. Như vậy nếu bị khoá thì không mất Zalo cá nhân.

## Lệnh khác

- Tính lại số đo một ngày: `npm run metrics -- 2026-12-25` (hoặc bấm "Cập nhật số đo" trên web).
- Tổng hợp AI tay một ngày: nhắn Claude Code "tổng hợp CSKH ngày 25/12", hoặc làm theo `tools/HUONG_DAN_AI.md`.
- Kiểm thử: `npm test`.
