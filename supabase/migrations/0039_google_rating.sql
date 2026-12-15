-- MỀM · Đánh giá Google (kênh 'gmap' trong store_app_reviews): ghi thêm điểm sao và tổng số đánh giá
-- đang hiện trên Google Maps tại ngày báo cáo, để theo dõi điểm tăng/giảm. Chạy lại an toàn.
alter table public.store_app_reviews add column if not exists rating numeric(2,1)
  check (rating is null or (rating >= 1 and rating <= 5));
alter table public.store_app_reviews add column if not exists total_count int
  check (total_count is null or total_count >= 0);
