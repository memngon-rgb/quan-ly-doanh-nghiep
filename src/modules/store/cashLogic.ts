import { addDays } from '../../core/format'

/** Mệnh giá trên phiếu nộp tiền, lớn đến nhỏ. */
export const DENOMS = [500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000, 500] as const
export type Denoms = Record<string, number>

export const denomTotal = (d: Denoms) => DENOMS.reduce((s, v) => s + v * (d[String(v)] || 0), 0)
export const sheetCount = (d: Denoms) => DENOMS.reduce((s, v) => s + (d[String(v)] || 0), 0)

/**
 * Số phiếu kế tiếp trong tháng (prefix vd "2612"): số lớn nhất đang có + 1.
 * Không đếm số phiếu, vì xoá một phiếu ở giữa thì số đếm trùng phiếu còn lại và không lưu được.
 */
export function nextSlipNo(prefix: string, used: string[]): string {
  const max = used.reduce((m, s) => (s.startsWith(`${prefix}-`) ? Math.max(m, Number(s.slice(prefix.length + 1)) || 0) : m), 0)
  return `${prefix}-${String(max + 1).padStart(2, '0')}`
}

/** Thứ trong tuần theo chuỗi yyyy-mm-dd: 0 = Chủ nhật … 6 = thứ 7. */
export const weekday = (s: string) => new Date(`${s}T00:00:00`).getDay()

/**
 * Kỳ nộp theo lịch: thứ 2 nộp doanh thu T6, T7, CN; thứ 6 nộp T2–T5.
 * Kỳ luôn kết thúc hôm trước ngày nộp. Nếu đã có phiếu trước đó thì bắt đầu ngay sau kỳ của phiếu đó.
 */
export function periodFor(handoverDate: string, lastTo: string | null): { from: string; to: string } {
  const to = addDays(handoverDate, -1)
  if (lastTo && lastTo < to) return { from: addDays(lastTo, 1), to }
  const wd = weekday(handoverDate)
  // thứ 2 → lùi về thứ 6 tuần trước; thứ 6 → lùi về thứ 2; ngày khác → lùi về thứ 2 hoặc thứ 6 gần nhất
  const back = wd === 1 ? 3 : wd === 5 ? 4 : wd >= 2 && wd <= 4 ? wd - 1 : wd === 6 ? 1 : 2
  return { from: addDays(handoverDate, -back), to }
}

/** Ngày nộp kế tiếp tính từ hôm nay (hôm nay là thứ 2 hoặc thứ 6 thì là hôm nay). */
export function nextHandoverDate(todayStr: string): string {
  for (let i = 0; i < 7; i++) {
    const d = addDays(todayStr, i)
    const wd = weekday(d)
    if (wd === 1 || wd === 5) return d
  }
  return todayStr
}

const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín']

function readTriple(n: number, full: boolean): string {
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), u = n % 10
  const out: string[] = []
  if (full || h > 0) out.push(`${DIGITS[h]} trăm`)
  if (t > 1) {
    out.push(`${DIGITS[t]} mươi`)
    if (u === 1) out.push('mốt')
    else if (u === 5) out.push('lăm')
    else if (u === 4) out.push('tư')
    else if (u > 0) out.push(DIGITS[u])
  } else if (t === 1) {
    out.push('mười')
    if (u === 5) out.push('lăm')
    else if (u > 0) out.push(DIGITS[u])
  } else if (u > 0) {
    if (full || h > 0) out.push('lẻ')
    out.push(DIGITS[u])
  }
  return out.join(' ')
}

/** Đọc số tiền bằng chữ, vd 1.250.500 → "Một triệu hai trăm năm mươi nghìn năm trăm đồng". */
export function moneyWords(amount: number): string {
  let n = Math.round(Math.abs(amount))
  if (n === 0) return 'Không đồng'
  const units = ['', ' nghìn', ' triệu', ' tỷ']
  const parts: string[] = []
  let i = 0
  const groups: number[] = []
  while (n > 0) { groups.push(n % 1000); n = Math.floor(n / 1000) }
  for (i = groups.length - 1; i >= 0; i--) {
    const g = groups[i]
    if (g === 0) continue
    const full = i < groups.length - 1
    parts.push(readTriple(g, full) + units[i % 4] + (i >= 4 ? ' tỷ' : ''))
  }
  const s = parts.join(' ').replace(/\s+/g, ' ').trim()
  return s.charAt(0).toUpperCase() + s.slice(1) + ' đồng'
}
