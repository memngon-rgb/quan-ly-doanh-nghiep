-- =====================================================================
-- 0030_thu_ngan_accounts.sql | GÁN CỬA HÀNG VÀ QUYỀN CHO TÀI KHOẢN THU NGÂN
-- Chạy SAU khi đã tạo 2 tài khoản trong Supabase → Authentication → Users → Add user
-- (tick Auto Confirm User). Thu ngân chỉ có 2 quyền: Chốt ca, Đánh giá food app.
-- Chạy lại nhiều lần vẫn an toàn.
-- =====================================================================
do $$
declare r record; uid uuid; bid uuid;
begin
  for r in select * from (values
    ('qlcncuulong.memngon@gmail.com', '%Cửu Long%'),
    ('qlch28thaodien.memngon@gmail.com', '%Thảo Điền%')
  ) as t(email, bname) loop
    select id into uid from auth.users where lower(email) = lower(r.email);
    select id into bid from public.branches where name ilike r.bname and is_active limit 1;
    if uid is null then raise notice 'Chưa thấy tài khoản %, hãy tạo trong Authentication trước', r.email; continue; end if;
    if bid is null then raise notice 'Không thấy chi nhánh %', r.bname; continue; end if;
    update public.profiles set role = 'staff', is_active = true, full_name = case when full_name = '' or full_name like '%@%' or full_name like 'ql%' then 'Thu ngân ' || (select name from public.branches where id = bid) else full_name end where id = uid;
    delete from public.user_branches where user_id = uid;
    insert into public.user_branches (user_id, branch_id) values (uid, bid);
    delete from public.user_permissions where user_id = uid;
    insert into public.user_permissions (user_id, perm) values (uid, 'store.close'), (uid, 'store.review');
  end loop;
end $$;
