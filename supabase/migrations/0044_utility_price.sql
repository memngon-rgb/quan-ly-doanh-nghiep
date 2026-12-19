-- =====================================================================
-- 0044_utility_price.sql  |  ĐIỆN NƯỚC: NHẬP THEO ĐƠN GIÁ (CHI NHÁNH THUÊ LẠI, KHÔNG CÓ HÓA ĐƠN GỐC)
-- Chỉ THÊM cột. Chạy lại nhiều lần vẫn an toàn.
-- Tiền điện = lượng × đơn giá × (1 + VAT%). Tiền nước = lượng × đơn giá × (1 + VAT%) + phí thoát nước & XLNT.
-- electric_cost / water_cost vẫn là tổng tiền (đã gồm VAT), các trang khác không đổi.
-- Để trống các cột này = tháng đó nhập theo hóa đơn như cũ.
-- =====================================================================

alter table public.store_utility_monthly add column if not exists electric_price numeric;  -- đơn giá điện chưa VAT (đ/kWh)
alter table public.store_utility_monthly add column if not exists electric_vat numeric;    -- % VAT điện, vd 10
alter table public.store_utility_monthly add column if not exists water_price numeric;     -- đơn giá nước chưa VAT (đ/m³)
alter table public.store_utility_monthly add column if not exists water_vat numeric;       -- % VAT nước, vd 5
alter table public.store_utility_monthly add column if not exists water_fee bigint;        -- phí thoát nước & XLNT (đã gồm VAT)

notify pgrst, 'reload schema';
