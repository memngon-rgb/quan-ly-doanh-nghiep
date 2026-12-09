-- =====================================================================
-- 0019_receivables_contract.sql  |  Phải thu: thêm loại "hợp đồng đặt trước" và ngày giao dự kiến
-- Chỉ THÊM cột. Chạy lại nhiều lần vẫn an toàn.
-- =====================================================================
alter table public.ar_invoices add column if not exists kind text not null default 'order'
  check (kind in ('order', 'contract'));            -- order: đơn đã bấm bill; contract: hợp đồng đặt trước, chưa giao
alter table public.ar_invoices add column if not exists delivery_date date;   -- ngày giao hàng dự kiến (ngày sẽ bấm bill)
alter table public.ar_invoices add column if not exists contract_no text not null default '';
