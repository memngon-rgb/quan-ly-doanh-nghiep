-- =====================================================================
-- 0053_marketing_campaigns.sql  |  MARKETING · DEAL / LIVESTREAM ĐANG CHẠY
-- Chỉ THÊM. Chạy lại nhiều lần vẫn an toàn. Chạy sau 0049_marketing_daily.sql.
-- 1) Bảng mkt_campaigns: deal theo kênh (ngày bắt đầu, ngày hết hạn voucher).
-- 2) Lần tạo bảng đầu tiên: ghi deal live ShopeeFood 19/12/2026 và món mới Xôi xá xíu 20/12/2026.
-- =====================================================================
do $$
declare fresh boolean := to_regclass('public.mkt_campaigns') is null;
begin
  create table if not exists public.mkt_campaigns (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    channel text not null,                    -- khoá nhóm kênh: shopeefood, grab, be, xanh_sm, tai_cho, mang_ve
    start_date date not null,
    end_date date not null,                   -- ngày cuối dùng được voucher (tính cả ngày này)
    item_codes text[] not null default '{}',  -- mã món iPOS được giảm
    note text not null default '',
    created_by uuid default auth.uid(),
    created_at timestamptz not null default now(),
    check (end_date >= start_date)
  );
  if fresh then
    insert into public.mkt_campaigns (name, channel, start_date, end_date, item_codes, note)
    values ('Live ShopeeFood: giảm 50% Xôi no nê', 'shopeefood', '2026-12-19', '2026-12-25', '{XO13}',
            'Bán voucher trên live thứ 7 19/12, dùng trong 7 ngày (19–25/12).');
    if not exists (select 1 from public.mkt_product_launches where lower(name) like '%xá xíu%') then
      insert into public.mkt_product_launches (name, launch_date, note)
      values ('Xôi xá xíu', '2026-12-20', 'Mở bán 20/12. Mã iPOS tự gắn khi món lên D5.');
    end if;
  end if;
end $$;

alter table public.mkt_campaigns enable row level security;
drop policy if exists mkt_campaign_select on public.mkt_campaigns;
drop policy if exists mkt_campaign_write on public.mkt_campaigns;
create policy mkt_campaign_select on public.mkt_campaigns for select
  using (public.has_perm('mkt.view') or public.has_perm('mkt.edit'));
create policy mkt_campaign_write on public.mkt_campaigns for all
  using (public.has_perm('mkt.edit')) with check (public.has_perm('mkt.edit'));
grant select, insert, update, delete on public.mkt_campaigns to authenticated;

notify pgrst, 'reload schema';
