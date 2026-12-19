-- So sánh điện nước giữa các chi nhánh (Báo cáo cửa hàng → Điện nước → So sánh chi nhánh)
-- Quyền riêng store.utility_compare: Chủ luôn có; Quản lý có sẵn; người khác thì Chủ cấp ở Quản trị → Người dùng.
-- Người có quyền này xem được tiền và chỉ số điện nước của MỌI chi nhánh (chỉ xem, không sửa).
-- Chỉ thêm, chạy lại an toàn.

insert into public.permissions (code, module, label) values
  ('store.utility_compare', 'store', 'Điện nước: so sánh giữa các chi nhánh (chỉ xem)')
on conflict (code) do nothing;

insert into public.role_permissions (role, perm) values
  ('manager', 'store.utility_compare')
on conflict do nothing;

drop policy if exists store_utility_compare_select on public.store_utility_monthly;
create policy store_utility_compare_select on public.store_utility_monthly for select
  using (public.has_perm('store.utility_compare'));

drop policy if exists store_meter_compare_select on public.store_meter_readings;
create policy store_meter_compare_select on public.store_meter_readings for select
  using (public.has_perm('store.utility_compare'));

notify pgrst, 'reload schema';
