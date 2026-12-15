-- MỀM · Đánh giá khách: ghi từng đánh giá (Google, food app), gắn nhóm vấn đề để tổng hợp theo tuần/tháng.
-- Nhóm: san_pham | dich_vu | van_hanh | con_nguoi. Vấn đề cụ thể lưu ở issues (nhãn tiếng Việt). Chạy lại an toàn.
create table if not exists public.store_customer_reviews (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id),
  review_date date not null,
  channel text not null,                                  -- shopee | grab | be | gsm | gmap
  stars int not null check (stars between 1 and 5),
  customer text not null default '',
  content text not null default '',                       -- khách viết gì
  groups text[] not null default '{}',                    -- nhóm vấn đề
  issues text[] not null default '{}',                    -- vấn đề cụ thể
  action text not null default '',                        -- nguyên nhân và cách xử lý
  photos text[] not null default '{}',
  author uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists store_customer_reviews_date on public.store_customer_reviews (branch_id, review_date);

alter table public.store_customer_reviews enable row level security;
drop policy if exists store_cust_review_select on public.store_customer_reviews;
drop policy if exists store_cust_review_write on public.store_customer_reviews;
create policy store_cust_review_select on public.store_customer_reviews for select
  using (public.can_access_branch(branch_id) and (public.has_perm('store.review') or public.has_perm('store.view')));
create policy store_cust_review_write on public.store_customer_reviews for all
  using (public.can_access_branch(branch_id) and public.has_perm('store.review'))
  with check (public.can_access_branch(branch_id) and public.has_perm('store.review'));
grant select, insert, update, delete on public.store_customer_reviews to authenticated;
