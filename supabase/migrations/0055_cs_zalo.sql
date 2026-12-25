-- =====================================================================
-- 0055_cs_zalo.sql  |  MARKETING · CHĂM SÓC KHÁCH HÀNG QUA NHÓM ZALO
-- Chỉ THÊM bảng và quyền. Chạy lại nhiều lần vẫn an toàn.
-- Chương trình zalo-worker/ (chạy 24/7 trên máy ở tiệm hoặc VPS) đăng nhập Zalo
-- bằng QR, ghi nhóm + tin nhắn vào đây, cuối ngày nhờ AI tổng hợp từng nhóm.
--   - Worker ghi bằng service_role (không qua RLS).
--   - Web đọc bằng quyền mkt.view / mkt.edit (đã có từ 0048).
--   - Số điện thoại trong tin nhắn được worker che trước khi ghi (09xx***123).
-- =====================================================================

-- Trạng thái kết nối (1 dòng). Web ghi "request" để nhờ worker làm việc:
--   'relogin'           = đăng nhập lại (hiện QR mới)
--   'summary:YYYY-MM-DD'= tổng hợp lại ngày đó
--   'sync'              = đọc lại danh sách nhóm
create table if not exists public.cs_zalo_status (
  id int primary key default 1 check (id = 1),
  state text not null default 'offline' check (state in ('offline','need_qr','online','error')),
  qr_image text,                 -- ảnh QR (data:image/png;base64,...) khi cần quét
  account_name text,
  own_uid text,
  message text,
  request text,
  last_seen timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.cs_zalo_status (id) values (1) on conflict (id) do nothing;

create table if not exists public.cs_zalo_groups (
  group_id text primary key,
  name text not null default '',
  avatar text,
  total_member int,
  is_tracked boolean not null default false, -- chỉ nhóm được chọn trên web mới đọc tin và tổng hợp
  note text,
  last_msg_at timestamptz,
  last_customer_msg_at timestamptz,
  last_staff_msg_at timestamptz,
  updated_at timestamptz not null default now()
);

-- Người trong nhóm. is_staff = người của Mềm (tài khoản đang đăng nhập tự là staff).
create table if not exists public.cs_zalo_members (
  uid text primary key,
  display_name text not null default '',
  is_staff boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.cs_zalo_messages (
  msg_id text primary key,
  group_id text not null references public.cs_zalo_groups (group_id) on delete cascade,
  sender_uid text not null,
  is_self boolean not null default false,
  sent_at timestamptz not null,
  msg_type text not null default '',
  text text not null default '',
  quote_text text,
  created_at timestamptz not null default now()
);
create index if not exists cs_zalo_messages_group_time on public.cs_zalo_messages (group_id, sent_at desc);
create index if not exists cs_zalo_messages_time on public.cs_zalo_messages (sent_at);

-- Tổng hợp mỗi nhóm mỗi ngày (giờ Việt Nam)
create table if not exists public.cs_zalo_daily (
  group_id text not null references public.cs_zalo_groups (group_id) on delete cascade,
  day date not null,
  summary text not null default '',
  mood text not null default 'binh_thuong' check (mood in ('tot','binh_thuong','chua_on','gap')),
  issues jsonb not null default '[]',      -- [{title, severity: thap|vua|cao, unhappy: bool}]
  done jsonb not null default '[]',        -- ["đã giao 40 phần lúc 10h", ...]
  advice text not null default '',
  customer_msgs int not null default 0,
  staff_msgs int not null default 0,
  unanswered int not null default 0,       -- tin khách cuối ngày chưa ai trả lời
  reply_avg_min numeric,                   -- thời gian trả lời trung bình (phút), null = không có tin khách
  reply_max_min numeric,
  model text,
  created_at timestamptz not null default now(),
  primary key (group_id, day)
);
create index if not exists cs_zalo_daily_day on public.cs_zalo_daily (day);

-- Việc cần làm: AI tạo từ tin nhắn, tự đóng khi thấy đã làm; người dùng cũng bấm "Xong" được.
create table if not exists public.cs_zalo_tasks (
  id uuid primary key default gen_random_uuid(),
  group_id text not null references public.cs_zalo_groups (group_id) on delete cascade,
  day date not null,                        -- ngày phát sinh
  title text not null,
  owner text,                               -- ai phụ trách (nếu tin nhắn có nói)
  status text not null default 'pending' check (status in ('pending','done')),
  source text not null default 'ai' check (source in ('ai','manual')),
  done_at timestamptz,
  done_by text,                             -- 'ai' hoặc tên người bấm
  created_at timestamptz not null default now()
);
create index if not exists cs_zalo_tasks_open on public.cs_zalo_tasks (status, group_id);

-- ---------- Quyền ----------
alter table public.cs_zalo_status enable row level security;
alter table public.cs_zalo_groups enable row level security;
alter table public.cs_zalo_members enable row level security;
alter table public.cs_zalo_messages enable row level security;
alter table public.cs_zalo_daily enable row level security;
alter table public.cs_zalo_tasks enable row level security;

do $$
declare t text;
begin
  foreach t in array array['cs_zalo_status','cs_zalo_groups','cs_zalo_members','cs_zalo_messages','cs_zalo_daily','cs_zalo_tasks'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select using (public.has_perm(''mkt.view'') or public.has_perm(''mkt.edit''))', t || '_select', t);
  end loop;
  -- Web chỉ được sửa vài chỗ: nhờ worker (status.request), chọn nhóm theo dõi, đánh dấu nhân viên, việc cần làm
  foreach t in array array['cs_zalo_status','cs_zalo_groups','cs_zalo_members','cs_zalo_tasks'] loop
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('create policy %I on public.%I for update using (public.has_perm(''mkt.edit'')) with check (public.has_perm(''mkt.edit''))', t || '_update', t);
  end loop;
end $$;

drop policy if exists cs_zalo_tasks_insert on public.cs_zalo_tasks;
create policy cs_zalo_tasks_insert on public.cs_zalo_tasks for insert with check (public.has_perm('mkt.edit'));
drop policy if exists cs_zalo_tasks_delete on public.cs_zalo_tasks;
create policy cs_zalo_tasks_delete on public.cs_zalo_tasks for delete using (public.has_perm('mkt.edit'));

grant select on public.cs_zalo_status, public.cs_zalo_groups, public.cs_zalo_members,
  public.cs_zalo_messages, public.cs_zalo_daily, public.cs_zalo_tasks to authenticated;
grant update (request) on public.cs_zalo_status to authenticated;
grant update (is_tracked, note) on public.cs_zalo_groups to authenticated;
grant update (is_staff) on public.cs_zalo_members to authenticated;
grant insert, update, delete on public.cs_zalo_tasks to authenticated;

grant select, insert, update, delete on public.cs_zalo_status, public.cs_zalo_groups, public.cs_zalo_members,
  public.cs_zalo_messages, public.cs_zalo_daily, public.cs_zalo_tasks to service_role;

notify pgrst, 'reload schema';
