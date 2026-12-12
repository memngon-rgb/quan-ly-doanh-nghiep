import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** Chưa cấu hình Supabase → chạy "bản xem thử" với dữ liệu minh họa lưu trong trình duyệt. */
export const isDemo = !url || !key

/** Đọc trước khi tạo client, vì client sẽ xóa phần này khỏi địa chỉ sau khi xử lý */
export const openedFromRecovery = /[#&]type=recovery(&|$)/.test(location.hash)
export const authLinkFailed = /[#&]error_code=/.test(location.hash)

export const supabase = isDemo ? null : createClient(url!, key!)

/** Dùng trong code đã kiểm tra !isDemo */
export function sb() {
  if (!supabase) throw new Error('Chưa cấu hình Supabase')
  return supabase
}
