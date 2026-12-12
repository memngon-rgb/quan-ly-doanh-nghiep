-- Sổ thu ngân: lưu số doanh thu trên hai phiếu chốt ca iPOS (máy quầy, máy app): gross, giảm giá, hoa hồng, VAT, số hóa đơn.
-- Chạy lại nhiều lần vẫn an toàn.
alter table public.fin_shift_closes add column if not exists sales jsonb not null default '{}'::jsonb;
notify pgrst, 'reload schema';
