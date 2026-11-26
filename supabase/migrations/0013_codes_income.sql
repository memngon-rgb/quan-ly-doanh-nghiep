-- =====================================================================
-- 0013_codes_income.sql  |  MÃ DANH MỤC + DANH MỤC THU THEO KÊNH
-- Chỉ THÊM cột, THÊM danh mục, ĐÁNH MÃ cho danh mục chưa có mã. Chạy lại nhiều lần vẫn an toàn.
-- =====================================================================

alter table public.fin_categories add column if not exists code text;
create unique index if not exists fin_categories_code_uq on public.fin_categories (code) where code is not null;

-- Mục mới: chuyển nội bộ, điều chuyển (không tính vào doanh thu hay chi phí của P&L)
-- Các mục: revenue, other_income, transfer, deduct, cogs_nvl, cogs_supplies, kitchen, store, office, invest, debt, event, other

-- 1) Danh mục thu theo kênh bán hàng (tiền về từ từng kênh, dùng đối soát; doanh thu P&L vẫn lấy từ báo cáo bán hàng)
insert into public.fin_categories (name, type, grp, pl_section, sort)
select v.name, v.type, v.grp, v.sec, v.sort
from (values
  ('Thu ví Grab',                                   'income',  'revenue', 'revenue',      11),
  ('Thu ShopeeFood',                                'income',  'revenue', 'revenue',      12),
  ('Thu BeFood',                                    'income',  'revenue', 'revenue',      13),
  ('Thu Xanh SM',                                   'income',  'revenue', 'revenue',      14),
  ('Thu ví MoMo',                                   'income',  'revenue', 'revenue',      15),
  ('Thu chuyển khoản khách',                        'income',  'revenue', 'revenue',      16),
  ('Thu thanh lý (dầu đã qua sử dụng, phế liệu)',   'income',  'other',   'other_income', 21),
  ('Thu nội bộ, điều chuyển',                       'income',  'other',   'transfer',     22),
  ('Chi nội bộ, điều chuyển',                       'expense', 'other',   'transfer',     171)
) as v(name, type, grp, sec, sort)
where not exists (select 1 from public.fin_categories c where c.name = v.name and c.type = v.type);

-- 2) Đánh mã: tiền tố theo mục P&L, số thứ tự theo thứ tự sắp xếp, nối tiếp số lớn nhất đã có
with pref as (
  select * from (values
    ('revenue','THU'),('other_income','THU'),('transfer','NB'),('deduct','GG'),
    ('cogs_nvl','GV'),('cogs_supplies','GV'),('kitchen','BEP'),('store','CH'),('office','VP'),
    ('invest','DT'),('debt','NO'),('event','SK'),('other','KH'),('','KH')
  ) as t(sec, p)
), todo as (
  select c.id, p.p,
         row_number() over (partition by p.p order by (c.type = 'expense'), c.sort, c.name) as rn
  from public.fin_categories c
  join pref p on p.sec = coalesce(c.pl_section, '')
  where c.code is null
)
update public.fin_categories c
   set code = t.p || lpad((t.rn + coalesce((
        select max((substring(x.code from '\d+$'))::int)
        from public.fin_categories x
        where x.code ~ ('^' || t.p || '\d+$')
     ), 0))::text, 2, '0')
  from todo t
 where c.id = t.id;

notify pgrst, 'reload schema';
