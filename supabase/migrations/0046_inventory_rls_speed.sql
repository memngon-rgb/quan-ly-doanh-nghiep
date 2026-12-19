-- MỀM · Tăng tốc đọc bảng Inventory và bán theo món.
-- Bọc has_perm(...) trong (select ...) để Postgres kiểm tra quyền MỘT lần mỗi truy vấn thay vì từng dòng.
-- Quyền giữ nguyên như 0038/0042. Chạy lại an toàn.

do $$
declare t text;
begin
  foreach t in array array['inv_purchase_lines','inv_cost_monthly','inv_recipes','inv_sync_runs'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for select using ((select public.has_perm(''finance.report'')))', t || '_select', t);
    execute format('create policy %I on public.%I for all using ((select public.has_perm(''finance.import''))) with check ((select public.has_perm(''finance.import'')))', t || '_write', t);
  end loop;
end $$;

-- bán theo món / giá vốn D01: chi nhánh vẫn xét từng dòng, chỉ phần quyền chạy một lần
drop policy if exists fin_item_sales_select on public.fin_item_sales;
create policy fin_item_sales_select on public.fin_item_sales for select
  using ((select public.has_perm('finance.report')) and ((select public.is_owner()) or public.can_access_branch(branch_id)));
drop policy if exists fin_item_cost_select on public.fin_item_cost_monthly;
create policy fin_item_cost_select on public.fin_item_cost_monthly for select
  using ((select public.has_perm('finance.report')) and ((select public.is_owner()) or public.can_access_branch(branch_id)));

notify pgrst, 'reload schema';
