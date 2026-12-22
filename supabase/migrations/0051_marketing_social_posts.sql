-- =====================================================================
-- 0051_marketing_social_posts.sql  |  MARKETING · BÀI ĐĂNG SOCIAL (từng bài)
-- Chạy SAU 0050_hourly_sales.sql. Chỉ THÊM bảng và quyền. Chạy lại nhiều lần vẫn an toàn.
-- Mỗi dòng là một bài đăng (nhập từ file Content Planner hằng tháng), để báo cáo
-- kinh doanh đặt lượt xem/tương tác cạnh doanh thu ngày.
--   Ô để trống (null) = chưa có số, khác với 0.
--   Trùng bài: cùng (nền tảng, url); bài chưa có url thì cùng (ngày, nền tảng, định dạng, nội dung).
-- Quyền: mkt.view (xem), mkt.edit (nhập, sửa, xóa) — đã tạo ở 0048.
-- =====================================================================

create table if not exists public.mkt_social_posts (
  id uuid primary key default gen_random_uuid(),
  post_date date not null,
  platform text not null,               -- Facebook, Instagram, TikTok, Threads...
  format text not null default '',      -- Reel, Video, Album, Ảnh, Bài...
  url text,
  title text not null default '',
  views bigint,                         -- lượt xem / hiển thị
  likes bigint,
  shares bigint,
  saves bigint,
  comments bigint,
  source text not null default 'import' check (source in ('manual','import','api')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists mkt_social_posts_url_uq
  on public.mkt_social_posts (platform, url) where url is not null;
create unique index if not exists mkt_social_posts_nourl_uq
  on public.mkt_social_posts (post_date, platform, format, title) where url is null;
create index if not exists mkt_social_posts_date on public.mkt_social_posts (post_date);

alter table public.mkt_social_posts enable row level security;

drop policy if exists mkt_posts_select on public.mkt_social_posts;
drop policy if exists mkt_posts_insert on public.mkt_social_posts;
drop policy if exists mkt_posts_update on public.mkt_social_posts;
drop policy if exists mkt_posts_delete on public.mkt_social_posts;
create policy mkt_posts_select on public.mkt_social_posts for select
  using (public.has_perm('mkt.view') or public.has_perm('mkt.edit'));
create policy mkt_posts_insert on public.mkt_social_posts for insert
  with check (public.has_perm('mkt.edit'));
create policy mkt_posts_update on public.mkt_social_posts for update
  using (public.has_perm('mkt.edit')) with check (public.has_perm('mkt.edit'));
create policy mkt_posts_delete on public.mkt_social_posts for delete
  using (public.has_perm('mkt.edit'));

grant select, insert, update, delete on public.mkt_social_posts to authenticated;

notify pgrst, 'reload schema';
