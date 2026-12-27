# d5-bu: lớp dự phòng cho D5

Luồng chính là `apps-script/MEM_WEB_SYNC.gs` (khoảng 8h13). `d5_bu.cjs` kiểm lại và ghi bù phần thiếu, dùng chung hàm tính với tệp đó.
Tác vụ Claude hằng ngày (9h23 và 12h23, có gắn Google Drive) chạy script này từ repo.

- `node tools/d5-bu/d5_bu.cjs kiem 14`: chỉ đọc, liệt kê ngày thiếu phần nào.
- `node tools/d5-bu/d5_bu.cjs bu 2026-12-26 file.xlsx`: ghi phần thiếu của một ngày rồi đọc lại.

`chua_co_bang` có `fin_d05_lines` nghĩa là chưa chạy migration 0054.
Đổi tên hoặc dời tệp này thì phải sửa lệnh trong tác vụ.
