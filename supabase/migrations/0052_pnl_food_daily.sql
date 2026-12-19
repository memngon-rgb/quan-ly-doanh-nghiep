-- =====================================================================
-- 0052_pnl_food_daily.sql  |  P&L: GIÁ VỐN NVL CỘNG SẴN THEO CỬA HÀNG × NGÀY
-- Trang P&L trước đây tải từng món bán (≈16.000 dòng/tháng) từ v_item_food_cost, mất hơn 30 giây.
-- Hàm này cộng trong DB rồi trả về vài trăm dòng. Quyền đọc vẫn theo RLS của bảng gốc (security invoker).
-- Chỉ thêm, chạy lại an toàn.
-- =====================================================================
create or replace function public.pnl_food_daily(p_from date, p_to date)
returns table (branch_id uuid, sale_date date, cost numeric)
language sql stable security invoker set search_path = public as $$
  select v.branch_id, v.sale_date, sum(v.cost)::numeric
    from public.v_item_food_cost v
   where v.sale_date between p_from and p_to and v.cost is not null
   group by v.branch_id, v.sale_date
$$;
grant execute on function public.pnl_food_daily(date, date) to authenticated;

notify pgrst, 'reload schema';
