-- 0056_bo_cs_zalo.sql | Bỏ chức năng Chăm sóc khách hàng (Zalo): xoá các bảng của 0055.
-- Chạy lại nhiều lần vẫn an toàn.
drop table if exists public.cs_zalo_tasks, public.cs_zalo_daily, public.cs_zalo_messages,
  public.cs_zalo_members, public.cs_zalo_groups, public.cs_zalo_status;

notify pgrst, 'reload schema';
