-- =====================================================================
-- 0057_marketing_content.sql  |  MARKETING · DUYỆT CONTENT
-- Chỉ THÊM. Chạy lại nhiều lần vẫn an toàn. Chạy sau 0048_marketing_social.sql (quyền mkt.view, mkt.edit).
-- 1) mkt_content: kịch bản.  2) mkt_content_decisions: nhật ký duyệt (chỉ thêm) để AI học gu.
-- 3) mkt_content_rules: tiêu chí, chỉ có hiệu lực khi được xác nhận.
-- =====================================================================
create table if not exists public.mkt_content (
  id uuid primary key default gen_random_uuid(),
  code bigint generated always as identity,       -- mã bài, dùng đặt tên file video
  source_key text unique,                         -- chống nhập trùng
  channel text not null check (channel in ('mem_chinh','muc_xoi','catering','bep_mem')),
  publish_date date not null,
  format text not null default '',
  problem text not null default '',
  idea text not null,
  goal text not null default '',
  hook text not null default '',
  body text not null default '',
  ending text not null default '',
  status text not null default 'cho_duyet' check (status in ('cho_duyet','can_sua','da_duyet','da_quay','bo')),
  feedback text not null default '',
  ai_score smallint check (ai_score between 1 and 10),
  ai_reason text not null default '',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists mkt_content_status_date on public.mkt_content (status, publish_date);

create table if not exists public.mkt_content_decisions (
  id bigint generated always as identity primary key,
  content_id uuid not null references public.mkt_content(id) on delete cascade,
  from_status text not null,
  to_status text not null,
  reasons text[] not null default '{}',
  note text not null default '',
  decided_by uuid default auth.uid(),
  decided_at timestamptz not null default now()
);
create index if not exists mkt_content_decisions_content on public.mkt_content_decisions (content_id, id desc);

create table if not exists public.mkt_content_rules (
  id uuid primary key default gen_random_uuid(),
  text text not null unique,
  evidence text not null default '',
  status text not null default 'de_xuat' check (status in ('de_xuat','ap_dung','bo')),
  created_at timestamptz not null default now()
);

alter table public.mkt_content enable row level security;
alter table public.mkt_content_decisions enable row level security;
alter table public.mkt_content_rules enable row level security;
drop policy if exists mkt_content_select on public.mkt_content;
drop policy if exists mkt_content_write on public.mkt_content;
drop policy if exists mkt_content_dec_select on public.mkt_content_decisions;
drop policy if exists mkt_content_dec_insert on public.mkt_content_decisions;
drop policy if exists mkt_content_rules_select on public.mkt_content_rules;
drop policy if exists mkt_content_rules_write on public.mkt_content_rules;
create policy mkt_content_select on public.mkt_content for select using (public.has_perm('mkt.view') or public.has_perm('mkt.edit'));
create policy mkt_content_write on public.mkt_content for all using (public.has_perm('mkt.edit')) with check (public.has_perm('mkt.edit'));
create policy mkt_content_dec_select on public.mkt_content_decisions for select using (public.has_perm('mkt.view') or public.has_perm('mkt.edit'));
create policy mkt_content_dec_insert on public.mkt_content_decisions for insert with check (public.has_perm('mkt.edit'));
create policy mkt_content_rules_select on public.mkt_content_rules for select using (public.has_perm('mkt.view') or public.has_perm('mkt.edit'));
create policy mkt_content_rules_write on public.mkt_content_rules for all using (public.has_perm('mkt.edit')) with check (public.has_perm('mkt.edit'));
grant select, insert, update, delete on public.mkt_content, public.mkt_content_rules to authenticated;
grant select, insert on public.mkt_content_decisions to authenticated;

-- Đổi trạng thái và ghi nhật ký trong cùng một lần. p_from khác trạng thái đang có thì báo lỗi, không ghi đè.
create or replace function public.mkt_content_decide(p_id uuid, p_from text, p_to text, p_reasons text[], p_note text)
returns void language plpgsql security invoker set search_path = public as $$
begin
  update public.mkt_content
     set status = p_to, updated_at = now(),
         feedback = case when p_to in ('can_sua','bo') then concat_ws('. ', nullif(array_to_string(p_reasons, ', '), ''), nullif(p_note, '')) else feedback end
   where id = p_id and status = p_from;
  if not found then raise exception 'Bài này vừa được đổi ở nơi khác. Hãy tải lại trang.'; end if;
  insert into public.mkt_content_decisions (content_id, from_status, to_status, reasons, note)
  values (p_id, p_from, p_to, coalesce(p_reasons, '{}'), coalesce(p_note, ''));
end $$;
revoke all on function public.mkt_content_decide(uuid, text, text, text[], text) from public, anon;
grant execute on function public.mkt_content_decide(uuid, text, text, text[], text) to authenticated;

notify pgrst, 'reload schema';
