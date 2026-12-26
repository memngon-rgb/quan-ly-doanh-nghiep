-- Tạm bỏ tính năng chăm sóc khách hàng qua Zalo (0055). Chạy lại 0055 khi làm lại.
drop table if exists public.cs_zalo_tasks, public.cs_zalo_daily, public.cs_zalo_messages, public.cs_zalo_members, public.cs_zalo_groups, public.cs_zalo_status cascade;
notify pgrst, 'reload schema';
