# Tổng hợp nhóm Zalo (cho lịch chạy Claude Code)

Việc này chạy trong phiên Claude Code, tính vào gói Claude đã mua. Không dùng API, không tốn thêm tiền.
Lịch chạy nhiều lần mỗi ngày.

## Chọn ngày
Giờ Việt Nam trước 7h thì tổng hợp ngày hôm qua (chốt ngày). Từ 7h trở đi thì tổng hợp hôm nay (tính đến lúc chạy).
```bash
D=$(TZ=Asia/Ho_Chi_Minh date +%H | awk '{print ($1<7)?"yesterday":"today"}'); DAY=$(TZ=Asia/Ho_Chi_Minh date -d "$D" +%F); echo $DAY
```

## Các bước
1. Lấy tin nhắn:
   ```bash
   NODE_USE_ENV_PROXY=1 node zalo-worker/tools/cs-export.mjs $DAY > /tmp/cs.json 2>/dev/null
   ```
   - Có `"error":"no_table"`, hoặc `groups` rỗng: dừng, báo một dòng.
2. Đọc `transcript` của từng nhóm.
   - Mỗi dòng: `[giờ] Tên: nội dung`.
     - "Tên (Mềm)" là người của Tiệm Xôi Mềm. "Chủ (Mềm)" là chủ tiệm, cũng là người đọc bản tổng hợp này.
     - Người không có "(Mềm)" có thể là khách hàng, hoặc nhân viên chưa được đánh dấu. Đoán theo nội dung.
   - Có hai loại nhóm:
     - **Nhóm khách hàng** (B2B, đặt tiệc, đại lý): khách cần gì, đã đáp ứng chưa, khách có vui không.
     - **Nhóm nội bộ** (tên có "Mềm", "team", "vận hành"…): vấn đề vận hành (thiếu người, hỏng hàng, sai quy trình…), ai phụ trách, hạn khi nào, xong chưa.
   - Chỉ dựa vào tin nhắn, không đoán thêm.
   - **Không chép tên hay số điện thoại của khách hàng** vào bản tổng hợp; gọi là "khách". Tên nhân viên Mềm thì được ghi.
   - Viết tiếng Việt, ngắn, rõ việc.
3. Viết `/tmp/cs-result.json`:
   ```json
   { "day": "<DAY>", "results": [ {
       "group_id": "...",
       "summary": "2-4 câu: đang xảy ra chuyện gì, tình hình ra sao",
       "mood": "tot | binh_thuong | chua_on | gap",
       "issues": [ {
           "title": "vấn đề cụ thể",
           "severity": "thap | vua | cao",
           "unhappy": true,
           "owner": "ai đang/nên xử lý, hoặc null",
           "reply": "tin nhắn gợi ý để CHỦ gửi vào nhóm xử lý việc này (lịch sự, ngắn, đúng giọng Mềm, xưng 'Mềm' hoặc 'chị/anh' theo ngữ cảnh), hoặc null nếu không cần trả lời"
       } ],
       "done": [ "việc đã làm xong" ],
       "advice": "1-2 câu: chủ nên làm gì với nhóm này, hoặc chuỗi rỗng",
       "new_tasks": [ { "title": "việc còn phải làm, bắt đầu bằng động từ", "owner": "tên hoặc null" } ],
       "closed_task_ids": [ "id trong open_tasks mà tin nhắn cho thấy đã làm xong" ]
   } ] }
   ```
   - `mood`:
     - `tot`: ổn, khách vui.
     - `chua_on`: có phàn nàn, chờ lâu (xem `metrics`), sai sót, thiếu người…
     - `gap`: chủ cần xử lý ngay.
   - Mỗi vấn đề còn treo, hoặc tin chưa ai trả lời, nên có `reply` để chủ bấm gửi luôn.
   - `new_tasks` không lặp việc đã có trong `open_tasks`.
4. Ghi lên web:
   ```bash
   NODE_USE_ENV_PROXY=1 node zalo-worker/tools/cs-save.mjs /tmp/cs-result.json
   ```
   Chạy lại cùng ngày vẫn an toàn: bản sau thay bản trước.
5. Kết thúc bằng 3-5 dòng:
   - ngày đã tổng hợp và số nhóm;
   - nhóm nào `gap` hoặc `chua_on`, vì sao;
   - số việc mới và số việc đã đóng.

Không sửa code, không commit, không mở PR, không gửi tin Zalo nào.
