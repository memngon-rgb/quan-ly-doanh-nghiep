-- Phân quyền theo chức năng: Kế toán nội bộ, MOD cửa hàng + "Tổng quan cửa hàng" (vấn đề đang mở)
-- Chỉ thêm, chạy lại an toàn. Chạy sau 0016.

-- 1) Quyền mới
insert into public.permissions (code, module, label) values
  ('finance.delete',  'finance', 'Xóa thu chi, số thực nhận'),
  ('store.view',      'store',   'Báo cáo cửa hàng: chỉ xem tất cả mục (không nhập, không sửa)'),
  ('store.overview',  'store',   'Tổng quan cửa hàng: vấn đề đang mở, đối soát cần giải trình')
on conflict (code) do nothing;

-- 2) Kế toán nội bộ: thấy hết, sửa được (để phân loại) nhưng KHÔNG xóa
--    Quản lý giữ quyền xóa. Chủ luôn có mọi quyền.
insert into public.role_permissions (role, perm) values
  ('manager',    'finance.delete'),
  ('manager',    'store.overview'),
  ('accountant', 'store.view'),
  ('accountant', 'store.overview')
on conflict do nothing;

-- 3) MOD cửa hàng: chỉ Báo cáo cửa hàng + Tổng quan cửa hàng, không có quyền nào của Tài chính
insert into public.role_permissions (role, perm) values
  ('store_mod', 'store.shift'), ('store_mod', 'store.review'), ('store_mod', 'store.revenue'),
  ('store_mod', 'store.utility'), ('store_mod', 'store.overview')
on conflict do nothing;

-- 4) Xóa thu chi và số thực nhận cần quyền finance.delete (trước đây dùng finance.edit)
drop policy if exists fin_tx_delete on public.fin_transactions;
create policy fin_tx_delete on public.fin_transactions for delete
  using (public.can_access_branch(branch_id) and public.has_perm('finance.delete'));
drop policy if exists fin_actual_delete on public.fin_recon_actuals;
create policy fin_actual_delete on public.fin_recon_actuals for delete
  using (public.can_access_branch(branch_id) and public.has_perm('finance.delete'));

-- 5) Quyền "chỉ xem" các mục Báo cáo cửa hàng: tách đọc và ghi
drop policy if exists store_shift_all on public.store_shift_reports;
drop policy if exists store_shift_select on public.store_shift_reports;
drop policy if exists store_shift_write on public.store_shift_reports;
create policy store_shift_select on public.store_shift_reports for select
  using (public.can_access_branch(branch_id) and (public.has_perm('store.shift') or public.has_perm('store.view')));
create policy store_shift_write on public.store_shift_reports for all
  using (public.can_access_branch(branch_id) and public.has_perm('store.shift'))
  with check (public.can_access_branch(branch_id) and public.has_perm('store.shift'));

drop policy if exists store_review_all on public.store_app_reviews;
drop policy if exists store_review_select on public.store_app_reviews;
drop policy if exists store_review_write on public.store_app_reviews;
create policy store_review_select on public.store_app_reviews for select
  using (public.can_access_branch(branch_id) and (public.has_perm('store.review') or public.has_perm('store.view')));
create policy store_review_write on public.store_app_reviews for all
  using (public.can_access_branch(branch_id) and public.has_perm('store.review'))
  with check (public.can_access_branch(branch_id) and public.has_perm('store.review'));

drop policy if exists store_meter_all on public.store_meter_readings;
drop policy if exists store_meter_select on public.store_meter_readings;
drop policy if exists store_meter_write on public.store_meter_readings;
create policy store_meter_select on public.store_meter_readings for select
  using (public.can_access_branch(branch_id) and (public.has_perm('store.utility') or public.has_perm('store.view')));
create policy store_meter_write on public.store_meter_readings for all
  using (public.can_access_branch(branch_id) and public.has_perm('store.utility'))
  with check (public.can_access_branch(branch_id) and public.has_perm('store.utility'));

drop policy if exists store_utility_all on public.store_utility_monthly;
drop policy if exists store_utility_select on public.store_utility_monthly;
drop policy if exists store_utility_write on public.store_utility_monthly;
create policy store_utility_select on public.store_utility_monthly for select
  using (public.can_access_branch(branch_id) and (public.has_perm('store.utility') or public.has_perm('store.view')));
create policy store_utility_write on public.store_utility_monthly for all
  using (public.can_access_branch(branch_id) and public.has_perm('store.utility'))
  with check (public.can_access_branch(branch_id) and public.has_perm('store.utility'));

drop policy if exists store_photos_select on storage.objects;
create policy store_photos_select on storage.objects for select
  using (bucket_id = 'store-photos'
         and public.can_access_branch(((storage.foldername(name))[1])::uuid)
         and (public.has_perm('store.shift') or public.has_perm('store.review') or public.has_perm('store.revenue')
              or public.has_perm('store.utility') or public.has_perm('store.view')));

-- 6) Vấn đề cần theo dõi của cửa hàng (hàng hư hỏng, sự cố...) hiện ở Tổng quan cửa hàng đến khi đóng
create table if not exists public.store_issues (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id),
  issue_date date not null default current_date,
  title text not null,
  detail text not null default '',
  status text not null default 'open' check (status in ('open', 'resolved')),
  resolved_at timestamptz,
  resolved_note text not null default '',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists store_issues_branch_status on public.store_issues (branch_id, status);
alter table public.store_issues enable row level security;
drop policy if exists store_issues_select on public.store_issues;
drop policy if exists store_issues_write on public.store_issues;
create policy store_issues_select on public.store_issues for select
  using (public.can_access_branch(branch_id) and public.has_perm('store.overview'));
create policy store_issues_write on public.store_issues for all
  using (public.can_access_branch(branch_id) and public.has_perm('store.overview'))
  with check (public.can_access_branch(branch_id) and public.has_perm('store.overview'));

grant select, insert, update, delete on public.store_issues to authenticated;

notify pgrst, 'reload schema';
