-- =====================================================================
-- 0039_bank_mail.sql  |  TỰ ĐƯA GIAO DỊCH VIETINBANK eFAST TỪ MAIL LÊN WEB
-- Apps Script MEM_BANK_MAIL.gs (chạy trên Gmail nhận thông báo eFAST, 5 phút/lần) đọc mail,
-- ghi nhật ký vào bank_mail_tx, rồi tạo/ghép dòng thu chi và cập nhật lệnh chi.
--   kind = 'balance'        mail "VietinBank eFAST xin thong bao" (biến động số dư)
--        = 'order_pending'  mail "điện chờ phê duyệt"
--        = 'order_approved' mail "điện được phê duyệt thành công"
-- Chống trùng: msg_id là mã mail Gmail; dòng thu chi tạo từ mail có external_key = 'efast|' || msg_id.
-- Chạy lại nhiều lần vẫn an toàn.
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
  auth_ok         boolean,              -- Gmail xác thực người gửi là vietinbank.vn (DKIM/DMARC/SPF pass)
  matched_tx_id   uuid references public.fin_transactions (id) on delete set null,
  created_at      timestamptz not null default now()
);
alter table public.bank_mail_tx add column if not exists processed_at timestamptz;  -- đã đưa lên web
alter table public.bank_mail_tx add column if not exists skip_reason text;          -- bỏ qua vì sao (mail giả, sai tài khoản)

create index if not exists bank_mail_tx_kind_time_idx on public.bank_mail_tx (kind, tx_time);
create index if not exists bank_mail_tx_order_idx on public.bank_mail_tx (order_no) where order_no is not null;
create index if not exists bank_mail_tx_todo_idx on public.bank_mail_tx (mail_at) where processed_at is null;

alter table public.bank_mail_tx enable row level security;
drop policy if exists bank_mail_tx_select on public.bank_mail_tx;
create policy bank_mail_tx_select on public.bank_mail_tx for select
  to authenticated using (public.is_owner());

-- Lệnh chi: ngày eFAST báo đã phê duyệt, và nguồn tạo lệnh (manual = dán tay, efast-mail = từ mail)
alter table public.pay_orders add column if not exists approved_at timestamptz;
alter table public.pay_orders add column if not exists source text not null default 'manual';

-- Khoá máy chủ (service_role) của Apps Script. service_role không bao giờ được đưa lên web;
-- 0003 chỉ cấp cho authenticated nên phải cấp riêng, và chỉ đúng các bảng script cần ghi.
grant select on all tables in schema public to service_role;
grant select, insert, update on public.bank_mail_tx to service_role;
grant insert, update on public.fin_transactions to service_role;
grant insert, update on public.pay_orders to service_role;

notify pgrst, 'reload schema';
