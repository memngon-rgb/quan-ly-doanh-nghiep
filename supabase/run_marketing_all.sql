-- CHẠY MỘT LẦN trong Supabase → SQL Editor: tạo các bảng Marketing (gộp 0048 + 0049 + 0050 + 0051). Chạy lại nhiều lần cũng an toàn.

-- ===== 0048_marketing_social.sql =====
-- =====================================================================
-- 0048_marketing_social.sql  |  MARKETING · CHỈ SỐ SOCIAL MEDIA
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

-- ===== 0049_marketing_daily.sql =====
-- =====================================================================
-- 0049_marketing_daily.sql  |  MARKETING · BÁO CÁO KINH DOANH NGÀY + ĐO HIỆU QUẢ SẢN PHẨM MỚI
-- Chỉ THÊM. Chạy lại nhiều lần vẫn an toàn. Chạy sau 0048.
-- 1) Cho người có quyền mkt.view ĐỌC (không sửa) doanh thu theo kênh và theo món (dữ liệu iPOS D5),
--    vẫn giới hạn theo chi nhánh được xem. Không mở fin_transactions (thu chi) hay số liệu tài chính khác.
-- 2) Bảng mkt_product_launches: sản phẩm mới cần đo hiệu quả.
-- =====================================================================

drop policy if exists fin_chan_select_mkt on public.fin_daily_channels;
create policy fin_chan_select_mkt on public.fin_daily_channels for select
  using (public.can_access_branch(branch_id) and public.has_perm('mkt.view'));

drop policy if exists fin_item_sales_select_mkt on public.fin_item_sales;
create policy fin_item_sales_select_mkt on public.fin_item_sales for select
  using (public.can_access_branch(branch_id) and public.has_perm('mkt.view'));

create table if not exists public.mkt_product_launches (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  item_codes text[] not null default '{}',  -- mã món iPOS (nhiều mã được); rỗng = chờ tự khớp theo tên khi món lên D5
  launch_date date,                         -- trống = lấy ngày bán đầu tiên của mã khớp
  target_qty_per_day numeric check (target_qty_per_day is null or target_qty_per_day > 0),
  target_revenue_per_day numeric check (target_revenue_per_day is null or target_revenue_per_day > 0),
  note text not null default '',
  is_active boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
-- Bản cũ của bảng (nếu đã chạy trước): cho phép chưa có mã, chưa có ngày, thêm mục tiêu doanh thu/ngày
alter table public.mkt_product_launches drop constraint if exists mkt_product_launches_item_codes_check;
alter table public.mkt_product_launches alter column item_codes set default '{}';
alter table public.mkt_product_launches alter column launch_date drop not null;
alter table public.mkt_product_launches add column if not exists target_revenue_per_day numeric
  check (target_revenue_per_day is null or target_revenue_per_day > 0);

alter table public.mkt_product_launches enable row level security;
drop policy if exists mkt_launch_select on public.mkt_product_launches;
drop policy if exists mkt_launch_write on public.mkt_product_launches;
create policy mkt_launch_select on public.mkt_product_launches for select
  using (public.has_perm('mkt.view') or public.has_perm('mkt.edit'));
create policy mkt_launch_write on public.mkt_product_launches for all
  using (public.has_perm('mkt.edit')) with check (public.has_perm('mkt.edit'));
grant select, insert, update, delete on public.mkt_product_launches to authenticated;

notify pgrst, 'reload schema';

-- ===== 0050_hourly_sales.sql =====
-- =====================================================================
-- 0050_hourly_sales.sql  |  DOANH THU THEO GIỜ (từ giờ trên hoá đơn trong file iPOS D5)
-- Chỉ THÊM. Chạy lại nhiều lần vẫn an toàn. Chạy sau 0049.
-- Apps Script MEM_WEB_SYNC.gs ghi bảng này cùng lúc với fin_daily_channels (xoá rồi ghi lại theo chi nhánh + ngày).
-- Một dòng = một chi nhánh, một ngày, một giờ (0..23 giờ VN), một kênh (cột "Nguồn" giữ nguyên tên như fin_daily_channels).
--   net    = cộng "Tổng tiền" (doanh thu thuần) của các dòng trong giờ đó
--   orders = số hoá đơn khác nhau; một hoá đơn tính vào giờ của dòng đầu tiên
-- =====================================================================

create table if not exists public.fin_hourly_sales (
  branch_id uuid not null references public.branches (id),
  sale_date date not null,
  hour smallint not null check (hour between 0 and 23),
  channel text not null,
  orders int not null default 0,
  net bigint not null default 0,
  created_at timestamptz not null default now(),
  primary key (branch_id, sale_date, hour, channel)
);
create index if not exists fin_hourly_sales_date_idx on public.fin_hourly_sales (sale_date);

alter table public.fin_hourly_sales enable row level security;

drop policy if exists fin_hourly_select on public.fin_hourly_sales;
drop policy if exists fin_hourly_write on public.fin_hourly_sales;

create policy fin_hourly_select on public.fin_hourly_sales for select
  using (public.can_access_branch(branch_id) and (public.has_perm('finance.report') or public.has_perm('mkt.view')));
create policy fin_hourly_write on public.fin_hourly_sales for all
  using (public.can_access_branch(branch_id) and public.has_perm('finance.import'))
  with check (public.can_access_branch(branch_id) and public.has_perm('finance.import'));

grant select, insert, update, delete on public.fin_hourly_sales to authenticated;
-- Apps Script dùng khoá service_role (bỏ qua RLS) nhưng vẫn cần GRANT
grant select, insert, update, delete on public.fin_hourly_sales to service_role;

notify pgrst, 'reload schema';

-- ===== 0051_marketing_social_posts.sql =====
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

notify pgrst, 'reload schema';
