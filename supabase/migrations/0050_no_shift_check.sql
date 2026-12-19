-- Bỏ bước "Kiểm ca" của MOD/SM (chị chốt 19/12/2026): ca đã chốt không còn bị khoá sau khi kiểm.
-- Thu ngân (store.close) và người nhập thu chi (finance.write) sửa được mọi ca của chi nhánh mình;
-- mỗi lần sửa vẫn ghi lịch sử như cũ. Không đụng dữ liệu. Chạy lại an toàn.
drop policy if exists fin_shift_update on public.fin_shift_closes;
create policy fin_shift_update on public.fin_shift_closes for update
  using (public.can_access_branch(branch_id)
         and (public.has_perm('store.close') or public.has_perm('finance.write')
              or public.has_perm('store.check') or public.has_perm('finance.edit')))
  with check (public.can_access_branch(branch_id)
              and (public.has_perm('store.close') or public.has_perm('finance.write') or public.has_perm('store.check') or public.has_perm('finance.edit')));

notify pgrst, 'reload schema';
