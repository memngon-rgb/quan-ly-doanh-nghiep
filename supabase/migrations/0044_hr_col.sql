-- =====================================================================
-- 0044_hr_col.sql  |  NHÂN SỰ · COL (CHI PHÍ LƯƠNG)
-- Chỉ THÊM bảng và quyền. Chạy lại nhiều lần vẫn an toàn.
-- (Số 0044: bỏ trống 0042, 0043 cho nhánh Marketing đang chờ gộp.)
--   hr_col_snapshots : số COL theo tháng, mỗi tháng 1 dòng. Cột data giữ nguyên
--                      khối JSON "số tháng dạng máy đọc" của file gốc
--                      MEM_COL_chi-phi-luong_HRM.md trên Drive (bản gốc duy nhất).
--                      Web chỉ đọc lại và tính COL, không tự sinh số.
-- Số lương là dữ liệu nhạy cảm: KHÔNG gán sẵn cho vai trò nào. Chủ luôn xem được;
-- người khác cần được cấp hr.view / hr.edit riêng.
-- =====================================================================

insert into public.permissions (code, module, label) values
  ('hr.view', 'hr', 'Nhân sự: xem COL chi phí lương'),
  ('hr.edit', 'hr', 'Nhân sự: nhập số COL theo tháng')
on conflict (code) do nothing;

create table if not exists public.hr_col_snapshots (
  month text primary key check (month ~ '^\d{4}-\d{2}$'),
  data jsonb not null,
  note text not null default '',
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);

alter table public.hr_col_snapshots enable row level security;

drop policy if exists hr_col_select on public.hr_col_snapshots;
drop policy if exists hr_col_write on public.hr_col_snapshots;
create policy hr_col_select on public.hr_col_snapshots for select
  using (public.has_perm('hr.view') or public.has_perm('hr.edit'));
create policy hr_col_write on public.hr_col_snapshots for all
  using (public.has_perm('hr.edit')) with check (public.has_perm('hr.edit'));

grant select, insert, update, delete on public.hr_col_snapshots to authenticated;

notify pgrst, 'reload schema';
