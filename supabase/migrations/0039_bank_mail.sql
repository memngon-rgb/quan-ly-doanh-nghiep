-- =====================================================================
-- 0039_bank_mail.sql  |  BẢNG TẠM: GIAO DỊCH ĐỌC TỪ MAIL VIETINBANK eFAST
-- Apps Script MEM_BANK_MAIL.gs (chạy trên Gmail nhận thông báo eFAST) ghi vào đây.
-- Bảng chỉ để ĐỐI CHIẾU: chưa tự sinh dòng thu chi trong fin_transactions.
--   kind = 'balance'        mail "VietinBank eFAST xin thong bao" (biến động số dư)
--        = 'order_pending'  mail "điện chờ phê duyệt"
--        = 'order_approved' mail "điện được phê duyệt thành công"
-- Chống trùng: msg_id là mã mail Gmail, quét lại bao nhiêu lần cũng không sinh dòng mới.
-- =====================================================================

create table if not exists public.bank_mail_tx (
  msg_id          text primary key,
  kind            text not null check (kind in ('balance', 'order_pending', 'order_approved')),
  mail_at         timestamptz not null,
  tx_time         timestamptz,          -- giờ giao dịch ghi trong mail (biến động)
  account_no      text,                 -- tài khoản của công ty
  amount          bigint not null,      -- biến động: có dấu (+ tiền vào, - tiền ra); lệnh: số dương
  balance         bigint,               -- số dư sau giao dịch
  counter_account text,
  counter_name    text,
  remarks         text not null default '',
  channel         text,
  order_no        text,                 -- mã giao dịch eFAST của lệnh (khớp pay_orders.order_no)
  auth_ok         boolean,              -- Gmail xác thực người gửi là vietinbank.vn (DKIM/DMARC pass)
  matched_tx_id   uuid references public.fin_transactions (id) on delete set null,
  created_at      timestamptz not null default now()
);

create index if not exists bank_mail_tx_kind_time_idx on public.bank_mail_tx (kind, tx_time);
create index if not exists bank_mail_tx_order_idx on public.bank_mail_tx (order_no) where order_no is not null;

alter table public.bank_mail_tx enable row level security;

drop policy if exists bank_mail_tx_select on public.bank_mail_tx;
create policy bank_mail_tx_select on public.bank_mail_tx for select
  to authenticated using (public.is_owner());

-- Khoá máy chủ (service_role) của Apps Script được ghi bảng này và đọc toàn bộ để đối chiếu.
-- service_role không bao giờ được đưa lên web; 0003 chỉ cấp cho authenticated nên phải cấp riêng.
grant select, insert, update on public.bank_mail_tx to service_role;
grant select on all tables in schema public to service_role;
