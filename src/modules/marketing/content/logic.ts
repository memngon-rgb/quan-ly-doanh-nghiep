export type Channel = 'mem_chinh' | 'muc_xoi' | 'catering' | 'bep_mem'
export type Status = 'cho_duyet' | 'can_sua' | 'da_duyet' | 'da_quay' | 'bo'

export interface Content {
  id: string; code: number; channel: Channel; publish_date: string; format: string; problem: string; idea: string; goal: string
  hook: string; body: string; ending: string; status: Status; feedback: string; ai_score: number | null; ai_reason: string
}
export interface Rule { id: string; text: string; evidence: string; status: 'de_xuat' | 'ap_dung' | 'bo' }

/** onCamera: chủ quán lên hình; các kênh còn lại chỉ thu voice. */
export const CHANNELS: Record<Channel, { label: string; brand: string; color: string; onCamera: boolean }> = {
  mem_chinh: { label: 'Mềm chính', brand: 'Tiệm Xôi Mềm', color: '#34c759', onCamera: true },
  muc_xoi: { label: 'Múc xôi', brand: 'Tiệm Xôi Mềm', color: '#ff9500', onCamera: false },
  catering: { label: 'Catering', brand: 'Tiệm Xôi Mềm', color: '#007aff', onCamera: false },
  bep_mem: { label: 'Bếp mềm', brand: 'Bếp Mềm', color: '#af52de', onCamera: false },
}
export const REASONS: Record<'can_sua' | 'bo', string[]> = {
  can_sua: ['Câu mở chưa hút', 'Dài quá', 'Nghe không tự nhiên', 'Sai thực tế', 'Kết chưa hay'],
  bo: ['Gượng ép', 'Nhạy cảm', 'Không hợp kênh', 'Trùng ý cũ', 'Không ra khách'],
}
export const BATCH = 6

/** Các chỗ [HỎI BẾP…] và [CHUYỆN THẬT…] còn trong kịch bản: chưa trả lời thì chưa quay. */
export function openQuestions(c: Pick<Content, 'hook' | 'body' | 'ending'>): string[] {
  return [...`${c.hook}\n${c.body}\n${c.ending}`.matchAll(/\[(HỎI BẾP|CHUYỆN THẬT)(?::\s*([^\]]*))?\]/g)]
    .map((m) => m[2]?.trim() || (m[1] === 'HỎI BẾP' ? 'Bếp xác nhận làm được không' : 'Đúng chuyện thật không'))
}

const days = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000)

/** Bài chờ duyệt còn kịp ngày đăng: bài gấp (trong 2 ngày tới) lên trước, rồi tới điểm cao. Điểm dưới 5 bị giữ lại. */
export function reviewQueue(rows: Content[], today: string): Content[] {
  return rows
    .filter((c) => c.status === 'cho_duyet' && c.publish_date >= today && (c.ai_score ?? 5) >= 5)
    .sort((a, b) => Number(days(a.publish_date, today) > 2) - Number(days(b.publish_date, today) > 2)
      || (b.ai_score ?? 5) - (a.ai_score ?? 5) || a.publish_date.localeCompare(b.publish_date) || a.code - b.code)
}
export const heldBack = (rows: Content[], today: string) => rows.filter((c) => c.status === 'cho_duyet' && c.publish_date >= today && (c.ai_score ?? 5) < 5)
export const overdue = (rows: Content[], today: string) => rows.filter((c) => c.status === 'cho_duyet' && c.publish_date < today)

export function dayLabel(d: string, today: string): string {
  const n = days(d, today)
  if (n === 0) return 'Hôm nay'
  if (n === 1) return 'Ngày mai'
  const [y, m, dd] = d.split('-').map(Number)
  return `${['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][new Date(y, m - 1, dd).getDay()]} ${dd}/${m}`
}
export const fileCode = (c: Content) => `${c.channel.toUpperCase().replace('_', '')}-${String(c.code).padStart(4, '0')}`
export const STATUS_LABEL: Record<Status, string> = { cho_duyet: 'Chờ duyệt', can_sua: 'Chờ sửa', da_duyet: 'Đã duyệt', da_quay: 'Đã quay', bo: 'Đã bỏ' }
