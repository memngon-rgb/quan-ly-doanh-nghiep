-- =====================================================================
-- 0042_marketing_social.sql  |  MARKETING · CHỈ SỐ SOCIAL MEDIA
-- Chỉ THÊM bảng và quyền. Chạy lại nhiều lần vẫn an toàn.
-- Marketing là cấp thương hiệu (không theo chi nhánh), nên không lọc can_access_branch.
--   mkt_social_accounts : các kênh/trang (Fanpage, Instagram, TikTok, YouTube, Zalo OA...)
--   mkt_social_stats    : số liệu theo kỳ (ngày, tuần hoặc tháng) của từng kênh.
--                         Ô để trống (null) = chưa có số, khác với 0.
-- Quyền: mkt.view (xem), mkt.edit (nhập số liệu, quản lý kênh). Chủ luôn có đủ.
-- =====================================================================

insert into public.permissions (code, module, label) values
  ('mkt.view', 'marketing', 'Marketing: xem chỉ số social media'),
  ('mkt.edit', 'marketing', 'Marketing: nhập số liệu, quản lý kênh')
on conflict (code) do nothing;
insert into public.role_permissions (role, perm) values
  ('manager', 'mkt.view')
on conflict do nothing;

create table if not exists public.mkt_social_accounts (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('facebook','instagram','tiktok','youtube','zalo','threads','other')),
  name text not null,
  url text not null default '',
  is_active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.mkt_social_stats (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.mkt_social_accounts (id) on delete cascade,
  period_from date not null,
  period_to date not null,
  followers bigint,        -- tổng người theo dõi tại ngày cuối kỳ
  posts int,               -- số bài/video đăng trong kỳ
  reach bigint,            -- số người tiếp cận
  views bigint,            -- lượt hiển thị / lượt xem
  engagements bigint,      -- tương tác: cảm xúc + bình luận + chia sẻ + lưu
  clicks bigint,           -- lượt nhấp liên kết
  messages int,            -- tin nhắn mới
  note text not null default '',
  source text not null default 'manual' check (source in ('manual','import','api')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (period_from <= period_to),
  unique (account_id, period_from, period_to)
);
create index if not exists mkt_social_stats_to on public.mkt_social_stats (period_to);

alter table public.mkt_social_accounts enable row level security;
alter table public.mkt_social_stats enable row level security;

drop policy if exists mkt_acc_select on public.mkt_social_accounts;
drop policy if exists mkt_acc_write on public.mkt_social_accounts;
create policy mkt_acc_select on public.mkt_social_accounts for select
  using (public.has_perm('mkt.view') or public.has_perm('mkt.edit'));
create policy mkt_acc_write on public.mkt_social_accounts for all
  using (public.has_perm('mkt.edit')) with check (public.has_perm('mkt.edit'));

drop policy if exists mkt_stats_select on public.mkt_social_stats;
drop policy if exists mkt_stats_write on public.mkt_social_stats;
create policy mkt_stats_select on public.mkt_social_stats for select
  using (public.has_perm('mkt.view') or public.has_perm('mkt.edit'));
create policy mkt_stats_write on public.mkt_social_stats for all
  using (public.has_perm('mkt.edit')) with check (public.has_perm('mkt.edit'));

grant select, insert, update, delete on public.mkt_social_accounts to authenticated;
grant select, insert, update, delete on public.mkt_social_stats to authenticated;

notify pgrst, 'reload schema';
