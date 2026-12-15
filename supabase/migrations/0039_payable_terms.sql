-- =====================================================================
-- 0039_payable_terms.sql  |  HẠN TRẢ NCC, TUỔI NỢ, LỊCH TRẢ
-- Ngày đầu kỳ của file Inventory (để ước tính tuổi nợ) và hạn trả, mức ưu tiên theo mã NCC.
-- Chỉ THÊM bảng/cột, chạy lại an toàn. Cần chạy sau 0027.
-- =====================================================================

alter table public.pay_ivt_balances add column if not exists period_from date;

-- code = mã NCC trên Inventory; dòng code '*' là hạn mặc định cho NCC chưa đặt riêng
create table if not exists public.pay_ivt_terms (
  code text primary key,
  term_days int not null default 30 check (term_days >= 0),
  priority smallint not null default 2 check (priority between 1 and 3), -- 1 ưu tiên, 2 thường, 3 có thể lùi
  note text not null default '',
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);

alter table public.pay_ivt_terms enable row level security;
grant select, insert, update, delete on public.pay_ivt_terms to authenticated;

drop policy if exists pay_ivt_terms_select on public.pay_ivt_terms;
drop policy if exists pay_ivt_terms_write on public.pay_ivt_terms;
create policy pay_ivt_terms_select on public.pay_ivt_terms for select
  using (public.has_perm('payable.view') or public.has_perm('payable.edit') or public.has_perm('debt.view'));
create policy pay_ivt_terms_write on public.pay_ivt_terms for all
  using (public.has_perm('payable.edit')) with check (public.has_perm('payable.edit'));

-- Trang Tổng nợ cần biết người nhận nào ứng với NCC nào để trừ tiền đã trả sau ngày chốt
drop policy if exists pay_ivt_links_select on public.pay_ivt_links;
create policy pay_ivt_links_select on public.pay_ivt_links for select
  using (public.has_perm('payable.view') or public.has_perm('payable.edit') or public.has_perm('debt.view'));

notify pgrst, 'reload schema';
