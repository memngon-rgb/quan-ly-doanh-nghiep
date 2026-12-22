# Quy tắc dự án

## Dữ liệu D5 (iPOS) phải lấy ĐỦ, không được rơi rụng
D5 là nguồn gốc của doanh thu. File gốc nằm ở Drive `RAW_D5_HANG_NGAY`, `apps-script/MEM_WEB_SYNC.gs` ghi lên web mỗi sáng.

1. Một ngày chỉ được coi là xong khi đủ 6 phần: `fin_daily_sales`, `fin_daily_channels`, `fin_daily_payments`, `fin_hourly_sales`, `fin_item_sales`, `fin_d05_lines` (từng dòng). Mỗi phần ghi xong phải đọc lại và khớp tổng D5.
2. Thiếu phần nào thì báo THIẾU và thử lại. Không đánh dấu xong, không bỏ qua im lặng.
3. Sửa script hay thêm bảng lấy từ D5: không được bỏ phần đang có. Cột iPOS mới thêm phải được giữ (`fin_d05_lines.extra`).
4. Không đưa tên và số điện thoại khách lên web.
5. Trang dùng số D5 phải phân biệt "chưa có số" với "bằng 0", và hiện `D5Check` khi thiếu ngày.
6. Trước khi phân tích hay báo cáo: kiểm tổng món và tổng giờ có bằng doanh thu kênh không. Thiếu thì đọc file gốc trên Drive, tìm nguyên nhân rồi mới kết luận.
