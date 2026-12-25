# Tổng hợp chăm sóc khách hàng mỗi ngày (cho lịch chạy Claude Code)

Việc này chạy mỗi sáng trong một phiên Claude Code, tính vào gói Claude đã mua: không dùng API, không tốn thêm tiền.
Mặc định tổng hợp **ngày hôm qua** (giờ Việt Nam).

1. Lấy tin nhắn:
   ```bash
   NODE_USE_ENV_PROXY=1 node zalo-worker/tools/cs-export.mjs > /tmp/cs.json 2>/dev/null
   ```
   (thêm `YYYY-MM-DD` để tổng hợp ngày khác)
   - Có `"error":"no_table"`: chủ chưa chạy `0055_cs_zalo.sql`. Dừng, báo một dòng.
   - `groups` rỗng: hôm đó không nhóm nào có tin, hoặc chưa chọn nhóm. Dừng, báo một dòng.
2. Đọc `/tmp/cs.json`. Với từng nhóm, đọc `transcript`:
   - "Mềm (...)" là nhân viên hoặc chủ tiệm Tiệm Xôi Mềm; "Khách" là phía khách.
   - Chỉ dựa vào tin nhắn, không đoán. Không ghi tên riêng hay số điện thoại của khách; gọi là "khách".
   - Viết tiếng Việt ngắn gọn.
3. Viết `/tmp/cs-result.json`:
   ```json
   { "day": "<day trong cs.json>", "results": [ {
       "group_id": "...",
       "summary": "2-4 câu: hôm đó nhóm trao đổi gì, tình hình ra sao",
       "mood": "tot | binh_thuong | chua_on | gap",
       "issues": [ { "title": "vấn đề cụ thể", "severity": "thap | vua | cao", "unhappy": true } ],
       "done": [ "việc đã làm xong" ],
       "advice": "1-2 câu gợi ý cho chủ, hoặc chuỗi rỗng",
       "new_tasks": [ { "title": "việc còn phải làm, bắt đầu bằng động từ", "owner": "tên NV hoặc null" } ],
       "closed_task_ids": [ "id trong open_tasks mà tin nhắn cho thấy đã làm xong" ]
   } ] }
   ```
   - `mood`:
     - `tot`: khách hài lòng.
     - `chua_on`: khách phàn nàn, chờ lâu (xem `metrics.reply_max_min`, `metrics.unanswered`) hoặc có sai sót.
     - `gap`: chủ cần xử lý ngay (khách rất bực, đòi huỷ, sai đơn lớn).
   - `new_tasks` không được lặp việc đã có trong `open_tasks`.
4. Ghi lên web:
   ```bash
   NODE_USE_ENV_PROXY=1 node zalo-worker/tools/cs-save.mjs /tmp/cs-result.json
   ```
   Báo lỗi nếu có. Chạy lại cùng ngày vẫn an toàn.
5. Kết thúc bằng tóm tắt 3-5 dòng:
   - số nhóm đã tổng hợp;
   - nhóm nào `gap` hoặc `chua_on`;
   - số việc mới và số việc đã đóng.

Không sửa code, không commit, không mở PR.
