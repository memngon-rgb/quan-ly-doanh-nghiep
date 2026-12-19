-- MỀM · Loại hàng Inventory cho giá vốn/tồn kho (để chia nhóm NVL, vật tư tiêu hao, hoá phẩm vệ sinh, CCDC, tài sản).
-- Chỉ thêm cột. Chạy lại an toàn.
alter table public.inv_cost_monthly add column if not exists item_class text;
notify pgrst, 'reload schema';
