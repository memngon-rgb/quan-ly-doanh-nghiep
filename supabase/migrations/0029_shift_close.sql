-- =====================================================================
-- 0029_shift_close.sql  |  CHỐT CA TRÊN WEB (thay sổ bàn giao ca) VÀ TỶ LỆ HOA HỒNG
-- Chỉ THÊM bảng, quyền và hàm. Chạy lại nhiều lần vẫn an toàn.
-- Thu ngân (quyền store.close) chốt từng ca: số POS, số thực tế từng phương thức, chi tiền mặt, ảnh.
-- Hàm sync_shift_close tự cộng các ca trong ngày thành doanh thu thực tế cả ngày (fin_recon_actuals)
-- và ghi chi, thu thêm tiền mặt vào Thu chi, để mục Đối soát dùng như cũ.
-- Quyền mới store.check: MOD, SM bấm "Đã kiểm" cho ca đã chốt.
-- =====================================================================

insert into public.permissions (code, module, label) values
  ('store.close', 'store', 'Sổ thu ngân: thu ngân chốt ca, nhập số cuối ca'),
  ('store.check', 'store', 'Kiểm ca: xác nhận các ca thu ngân đã chốt')
on conflict (code) do nothing;

insert into public.role_permissions (role, perm) values
  ('manager', 'store.close'),
  ('store_mod', 'store.close'),
  ('manager', 'store.check'),
  ('store_mod', 'store.check')
on conflict do nothing;

-- 1) Mỗi dòng là một ca của một cửa hàng
create table if not exists public.fin_shift_closes (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id),
  close_date date not null,
  shift text not null check (shift in ('morning', 'evening')),
  -- [{src, pos, app, actual, reason}] src: cash | momo | transfer | grab | shopee | be | gsm
  lines jsonb not null default '[]'::jsonb,
  cash_count bigint not null default 0,            -- tiền đếm trong két cuối ca (gồm tiền lẻ để lại)
  open_float bigint not null default 1000000,      -- tiền lẻ để lại két
  expenses jsonb not null default '[]'::jsonb,     -- [{amount, note}] chi tiền mặt theo phiếu chi
  other_income jsonb not null default '[]'::jsonb, -- [{amount, note}] thu thêm tiền mặt
  cancels jsonb not null default '[]'::jsonb,      -- [{bad_no, bad_amount, good_no, good_amount, reason}]
  note text not null default '',
  photos jsonb not null default '[]'::jsonb,       -- [{label, path}] ảnh trong kho store-photos
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  checked_by uuid,
  checked_at timestamptz,
  check_note text not null default '',
  unique (branch_id, close_date, shift)
);
create index if not exists fin_shift_closes_date_idx on public.fin_shift_closes (close_date);
alter table public.fin_shift_closes enable row level security;

drop policy if exists fin_shift_select on public.fin_shift_closes;
drop policy if exists fin_shift_insert on public.fin_shift_closes;
drop policy if exists fin_shift_update on public.fin_shift_closes;
create policy fin_shift_select on public.fin_shift_closes for select
  using (public.can_access_branch(branch_id)
         and (public.has_perm('store.close') or public.has_perm('store.check') or public.has_perm('store.view') or public.has_perm('finance.view')));
create policy fin_shift_insert on public.fin_shift_closes for insert
  with check (public.can_access_branch(branch_id) and (public.has_perm('store.close') or public.has_perm('finance.write')));
-- Ca đã kiểm thì chỉ người có quyền store.check hoặc finance.edit sửa được
create policy fin_shift_update on public.fin_shift_closes for update
  using (public.can_access_branch(branch_id)
         and ((checked_at is null and (public.has_perm('store.close') or public.has_perm('finance.write')))
              or public.has_perm('store.check') or public.has_perm('finance.edit')))
  with check (public.can_access_branch(branch_id)
              and (public.has_perm('store.close') or public.has_perm('finance.write') or public.has_perm('store.check') or public.has_perm('finance.edit')));

-- 2) Tỷ lệ hoa hồng từng kênh (lấy từ iPOS), có ngày áp dụng. Grab đổi cách tính thì thêm một dòng mới.
create table if not exists public.fin_channel_rates (
  source text not null,
  rate numeric(8, 5) not null check (rate >= 0 and rate < 1),
  effective_from date not null,
  note text not null default '',
  primary key (source, effective_from)
);
alter table public.fin_channel_rates enable row level security;
drop policy if exists fin_rates_select on public.fin_channel_rates;
drop policy if exists fin_rates_write on public.fin_channel_rates;
create policy fin_rates_select on public.fin_channel_rates for select using (auth.uid() is not null);
create policy fin_rates_write on public.fin_channel_rates for all
  using (public.has_perm('finance.edit')) with check (public.has_perm('finance.edit'));
insert into public.fin_channel_rates (source, rate, effective_from, note) values
  ('grab',   0.24538, '2026-01-01', 'Theo cấu hình kênh bán hàng trên iPOS'),
  ('shopee', 0.19640, '2026-01-01', 'Theo cấu hình kênh bán hàng trên iPOS'),
  ('be',     0.15000, '2026-01-01', 'Theo cấu hình kênh bán hàng trên iPOS'),
  ('gsm',    0.16000, '2026-01-01', 'Theo cấu hình kênh bán hàng trên iPOS')
on conflict do nothing;

-- 3) Đồng bộ ca vừa lưu sang Thu chi và doanh thu thực tế cả ngày (chạy với quyền hệ thống, có kiểm quyền bên trong)
create or replace function public.sync_shift_close(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  c public.fin_shift_closes;
  e jsonb;
  i int;
  r record;
  lbl text;
begin
  select * into c from public.fin_shift_closes where id = p_id;
  if not found then raise exception 'Không tìm thấy ca này'; end if;
  if not (public.can_access_branch(c.branch_id)
          and (public.has_perm('store.close') or public.has_perm('finance.write') or public.has_perm('store.check'))) then
    raise exception 'Bạn không có quyền ghi ca này';
  end if;
  lbl := case c.shift when 'morning' then 'ca sáng' else 'ca tối' end;

  delete from public.fin_transactions where branch_id = c.branch_id and external_key like 'shift|' || c.id::text || '|%';
  i := 0;
  for e in select * from jsonb_array_elements(coalesce(c.expenses, '[]'::jsonb)) loop
    i := i + 1;
    if coalesce((e->>'amount')::bigint, 0) > 0 then
      insert into public.fin_transactions (branch_id, tx_date, type, amount, method, note, source, external_key)
      values (c.branch_id, c.close_date, 'expense', (e->>'amount')::bigint, 'cash', '[Chốt ' || lbl || '] ' || coalesce(e->>'note', ''), 'manual', 'shift|' || c.id::text || '|e' || i);
    end if;
  end loop;
  i := 0;
  for e in select * from jsonb_array_elements(coalesce(c.other_income, '[]'::jsonb)) loop
    i := i + 1;
    if coalesce((e->>'amount')::bigint, 0) > 0 then
      insert into public.fin_transactions (branch_id, tx_date, type, amount, method, note, source, external_key)
      values (c.branch_id, c.close_date, 'income', (e->>'amount')::bigint, 'cash', '[Chốt ' || lbl || '] ' || coalesce(e->>'note', ''), 'manual', 'shift|' || c.id::text || '|i' || i);
    end if;
  end loop;

  for r in
    select l.src as src, sum(l.actual) as amt,
           coalesce(string_agg(nullif(trim(l.reason), ''), '. '), '') as why
    from public.fin_shift_closes s
    cross join lateral jsonb_to_recordset(s.lines) as l(src text, pos bigint, app bigint, actual bigint, reason text)
    where s.branch_id = c.branch_id and s.close_date = c.close_date and l.actual is not null
    group by l.src
  loop
    insert into public.fin_recon_actuals (branch_id, source, date_from, date_to, amount, explain, explain_status)
    values (c.branch_id, r.src, c.close_date, c.close_date, r.amt, r.why, case when r.why <> '' then 'explained' else 'none' end)
    on conflict (branch_id, source, date_from, date_to) do update
      set amount = excluded.amount,
          explain = excluded.explain,
          explain_status = case when public.fin_recon_actuals.explain_status = 'approved' and public.fin_recon_actuals.explain = excluded.explain
                                then 'approved' else excluded.explain_status end,
          updated_at = now();
  end loop;
end $$;
revoke all on function public.sync_shift_close(uuid) from public, anon;
grant execute on function public.sync_shift_close(uuid) to authenticated;

-- 4) MOD, SM bấm "Đã kiểm" (hoặc bỏ dấu kiểm khi p_ok = false)
create or replace function public.check_shift_close(p_id uuid, p_ok boolean, p_note text default '')
returns void language plpgsql security definer set search_path = public as $$
declare b uuid;
begin
  select branch_id into b from public.fin_shift_closes where id = p_id;
  if b is null then raise exception 'Không tìm thấy ca này'; end if;
  if not (public.can_access_branch(b) and public.has_perm('store.check')) then raise exception 'Bạn không có quyền kiểm ca'; end if;
  update public.fin_shift_closes
     set checked_by = case when p_ok then auth.uid() else null end,
         checked_at = case when p_ok then now() else null end,
         check_note = coalesce(p_note, '')
   where id = p_id;
end $$;
revoke all on function public.check_shift_close(uuid, boolean, text) from public, anon;
grant execute on function public.check_shift_close(uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';
