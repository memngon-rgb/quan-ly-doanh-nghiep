# Trạng thái dự án (15/12/2026)

Nhánh `claude/practical-fermat-30sj9h` (đã push, chưa gộp main): thêm đồng bộ VietinBank eFAST từ mail (mục dưới).

## Đang làm dở
- `src/modules/finance/reconLogic.ts:71` — ngày bán của tiền Xanh SM. Tiếp: kiểm với sao kê (cần xác nhận), rồi lùi 1 ngày như nhánh Grab.
- `src/modules/payables/inventory.ts:20` — đọc file công nợ Inventory. Tiếp: nhập một file thật ở tab "Còn nợ", so tổng nợ, gắn người nhận còn thiếu.
- `apps-script/MEM_WEB_SYNC.gs` — D5 lên web (đã chạy tự động mỗi sáng ~8h13). 18/12: thêm ghi bán theo món (`fin_item_sales`, trang Food cost). Tiếp: chủ dán lại CẢ tệp vào Apps Script.
- `src/modules/debts/logic.ts:3` — Tổng nợ. Tiếp: chốt khoản chi hộ chưa hoàn, rồi lập lịch trả theo dòng tiền.
- `src/modules/store/StoreHub.tsx:76` — Kiểm hàng mới có khung trống. Tiếp: xin mẫu phiếu, dựng form và migration.
- `src/modules/finance/PnL.tsx:13` — P&L theo khung mới. Tiếp: chờ đủ chi phí và đối soát xong.

## Mới thêm (15/12/2026), cần chủ chạy migration 0039
- Công nợ NCC: hạn trả, mức ưu tiên theo NCC; cột Quá hạn / Đến hạn 7 ngày ở tab "Còn nợ"; tab mới "Lịch trả" chia tiền theo tuần; Tổng nợ lấy số quá hạn, đến hạn 30 ngày của NCC. Logic `src/modules/payables/aging.ts`.
- Tuổi nợ là ƯỚC TÍNH (file Inventory không có từng hóa đơn): trả nợ cũ trước, hàng nhập đều trong kỳ. Cần ngày đầu kỳ của file (tự đọc từ đầu file, sửa được).
- Chưa chạy `0039_payable_terms.sql`: vẫn xem được (hạn mặc định 30 ngày), nhưng không lưu được hạn riêng và ngày đầu kỳ.

## Đã xong và chạy được
Kiểm chứng chung: `tsc --noEmit` không lỗi (12/12). Việc này chỉ chứng minh biên dịch được; chạy thực tế từng mục dưới đây (cần xác nhận).
- Sổ thu chi, danh mục có mã, tự phân loại: `4184bca`, `911bd84`
- Công nợ NCC, Chi phí vận hành, tự đóng và tạo lệnh từ sao kê: `0db7de5`, `be3cdad`, `aecb9d1`
- Phải thu khách: `3a5ed7d` (migration 0018–0021 đã chạy chưa: cần xác nhận)
- Giao diện điện thoại, tên và logo: `be3cdad`, `579708d`
- Gộp trong `e29f523`, commit không mô tả (cần xác nhận từng mục):
  - Tạm ứng `src/modules/advances/`, Tổng nợ `src/modules/debts/`
  - Chốt ca `src/modules/store/ShiftClose.tsx`, theo người nhận `src/modules/finance/Counterparties.tsx`
  - Đặt lại PIN `supabase/functions/admin-users/` (đã deploy chưa: cần xác nhận)

## Đồng bộ VietinBank eFAST từ mail (xong, đang chạy tự động từ 15/12)
Chủ KHÔNG nhập tay sao kê VietinBank eFAST nữa. Mail eFAST → Apps Script → Supabase.
- Hộp thư nhận: phuongoanh.14071999@gmail.com (chỉ VietinBank; mail VPBank cá nhân KHÔNG dùng). Project Apps Script "MEM_BANK_MAIL" tạo bằng chính tài khoản này, trigger `memBANK_tuDong` 5 phút/lần (0 token Claude). Project cũ dưới tài khoản memngon: bỏ, không cài trigger (hộp đó thiếu mail số dư).
- Mã: luật thuần `src/modules/bankmail/logic.ts` (planBalance, planOrders, balanceGaps) → `npm run build:gas` sinh `apps-script/MEM_BANK_LOGIC.gs` và tệp dán một lần `apps-script/MEM_BANK_TRON_BO.gs`. Sửa luật thì build lại, chủ dán lại TRON_BO vào Apps Script. Script Property `SB_WEB_KEY` = khoá secret (chủ tự dán, không đưa vào chat).
- DB: migration `0039_bank_mail.sql` (đã chạy): bảng nhật ký `bank_mail_tx` (msg_id khoá chính, kind balance/order_pending/order_approved, processed_at, matched_tx_id); `pay_orders.approved_at`, `pay_orders.source` ('efast-mail' khi mail tạo). Thu chi do mail tạo có `external_key = efast|<msg_id>`, chi nhánh CÔNG TY, tài khoản 119002970964.
- Luật: mail số dư ghép dòng chuyển khoản sẵn có (cùng loại, số tiền, lệch ≤1 ngày, nội dung hoặc TK đối ứng) rồi mới tạo mới, tự phân loại như nhập sao kê. Lệnh: theo mã eFAST; lệnh tay chưa mã thì điền mã khi cùng tiền + cùng nội dung; mail trừ tiền "CT DI:<mã> + nội dung lệnh" → Đã chi; tệp lương F… ghép chùm trừ tiền cùng giây có tổng bằng lệnh; hoá đơn (nội dung "null") ghép khoản trừ duy nhất đúng tiền trong 7 ngày; mail chờ duyệt quá 3 ngày không duyệt, không có tiền đi → không tạo / lệnh mail cũ chuyển huỷ.
- Kết quả lần nạp 15/12 (đã kiểm DB): 344 mail; ghép 108 dòng nhập tay 30/11–09/12, tạo 120 dòng 10–15/12 (17 dòng "Chưa phân loại" chờ chủ xếp), tạo 23 lệnh, cập nhật 20; chuỗi số dư 01/12→nay không hở; 0 khoá trùng.
- Còn lại: gộp nhánh vào main + deploy để hiện nhãn "Đã duyệt trên eFAST…" (`src/modules/payables/DebtTab.tsx`); theo dõi log "CẢNH BÁO chuỗi số dư hở" trong Apps Script → Lần thực thi.
- Bẫy đã gặp: UrlFetchApp từ chối URL có `|` `"` chưa mã hoá; ghi chú dán tay có tiền tố mã ngân hàng, đuôi "; thoi gian GD:…" và " | ghi chú" → so nội dung qua `body()`; service_role cần `grant select on all tables` (có trong 0039); API quản trị api.supabase.com không dùng được → migration chủ tự chạy trong SQL Editor.

## Việc tiếp theo, theo thứ tự phụ thuộc
1. Xác nhận migration 0016–0034 đã chạy đến đâu (`supabase/migrations/`), rồi deploy `admin-users`.
2. Chạy thử trên app các mục gộp trong `e29f523`.
3. Chạy D5 sync (cần khoá do chủ tự dán).
4. Sửa ngày Xanh SM, thử file Inventory thật.
5. Đối soát đủ doanh thu và chi phí, gồm khoản chi hộ.
6. Lập kế hoạch trả nợ.
7. Dựng Kho/kiểm hàng (cần cho giá vốn).
8. Dựng lại P&L (phụ thuộc bước 5 và 7).

## Quyết định kỹ thuật đã chốt
- Repo public: không đưa khoá, dữ liệu thật; file thật để ở `mau-bao-cao/` (git bỏ qua).
- Commit bằng email noreply; hỏi trước khi push.
- Migration chỉ thêm, chạy lại an toàn; chủ tự chạy trong SQL Editor (không giao mật khẩu DB).
- Không thao tác duyệt hay tạo lệnh trên ngân hàng: tiền do chủ tự duyệt.
- Chỉ đóng lệnh khi khớp đúng đợt: tránh đợt 1 đóng nhầm đợt 2.
- Sổ thu chi theo dòng tiền, P&L theo thực dùng: giá vốn không lấy thẳng tiền mua trong kỳ.
- Tạm ứng không tính chi phí cho đến khi quyết toán: tránh tính hai lần.
- Ship tách nhiều loại: mỗi loại có người chịu phí khác nhau.
- Chi phí bếp tổng, văn phòng phân bổ cho cửa hàng còn hoạt động trong kỳ.
- Thiết kế ráp vào màn hình đang có: thêm bước duyệt mới làm rườm rà.
- D5 sync dùng file và hàm mới, không tạo trigger mới: tránh ảnh hưởng luồng đang chạy.

## Sự cố D5 theo món (18/12/2026)
- Triệu chứng: Food cost % trống từ 15/12; doanh thu, kênh, PTTT vẫn lên đủ mỗi ngày.
- Nguyên nhân: phần ghi theo món (RPC `ingest_d05_items`, script "D05_items_to_supabase") chỉ nằm trong Apps Script, không có trong repo. Đêm 16/12 dán bản repo (thêm PTTT) đè mất nó.
- Sửa: gộp vào `MEM_WEB_SYNC.gs` (xoá rồi chèn theo ngày + chi nhánh, đọc lại đối chiếu); khoá nhật ký đổi `WEB_DA_GHI_V2` để 7 ngày gần nhất tự ghi lại. Đã bù 15–17/12 trực tiếp, cộng món khớp từng đồng với doanh thu web.
- Luật: Apps Script chỉ được dán từ repo; không sửa riêng trong Apps Script.

## Đã thử và loại
- Upsert với `onConflict` khi lưu: PostgREST báo lỗi, đổi sang kiểm trước rồi chèn.
- Khớp khoản chi bỏ qua số đợt: đánh dấu "đã chi" sai.
- Tự coi mọi chuyển khoản tên người là chuyển nội bộ: phân loại nhầm.
- Để chi phí vận hành chung trang Công nợ NCC: chủ thấy không đúng chỗ, đã tách.
- Một danh mục ship chung: không phân biệt được ship NCC, khách, sự kiện, nội bộ.
- Lấy phải thu từ báo cáo công nợ iPOS: luôn trống vì POS ghi đã thu đủ.
- Nhập đối soát từ file Sheet: chủ không còn dùng, đã bỏ nút.
