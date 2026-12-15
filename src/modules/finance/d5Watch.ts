import { addDays, iso, vnDate } from '../../core/format'
import type { Branch } from '../../core/types'

/** Giờ D5 thường đã về (Apps Script nạp khoảng 10h sáng hôm sau). Sau giờ này mà chưa có số hôm qua thì cảnh báo. */
export const D5_DUE_HOUR = 11
const LOOKBACK = 7

export interface D5Gap { branch: string; days: string[] }

/**
 * Tìm ngày thiếu D5 trong 7 ngày gần nhất, theo từng chi nhánh đang bật.
 * - Ngày phải có: hôm qua nếu đã qua 11h, chưa đến 11h thì hôm kia (D5 hôm qua chưa tới hạn).
 * - Chỉ xét chi nhánh từng có doanh thu trong dữ liệu đã tải (bỏ "CÔNG TY"), và chỉ từ ngày đầu tiên có số.
 * Hàm thuần, không gọi mạng: dùng lại dữ liệu trang Tổng quan đã tải.
 */
export function findD5Gaps(sales: { branch_id: string; sale_date: string }[], branches: Branch[], branchId: string, now = new Date()): D5Gap[] {
  const last = addDays(iso(now), now.getHours() >= D5_DUE_HOUR ? -1 : -2)
  const has = new Set(sales.map((s) => `${s.branch_id}|${s.sale_date}`))
  const first = new Map<string, string>()
  for (const s of sales) { const f = first.get(s.branch_id); if (!f || s.sale_date < f) first.set(s.branch_id, s.sale_date) }
  const gaps: D5Gap[] = []
  for (const b of branches) {
    if (!b.is_active || (branchId && b.id !== branchId)) continue
    const start = first.get(b.id)
    if (!start) continue
    const days: string[] = []
    for (let i = LOOKBACK - 1; i >= 0; i--) {
      const d = addDays(last, -i)
      if (d >= start && !has.has(`${b.id}|${d}`)) days.push(d)
    }
    if (days.length) gaps.push({ branch: b.name.split('-').pop()!.trim(), days })
  }
  return gaps
}

/** Gộp ngày liên tiếp: 09/12–15/12, 03/12 */
export function daysLabel(days: string[]): string {
  const out: string[] = []
  for (let i = 0; i < days.length; i++) {
    let j = i
    while (j + 1 < days.length && addDays(days[j], 1) === days[j + 1]) j++
    out.push(i === j ? vnDate(days[i]).slice(0, 5) : `${vnDate(days[i]).slice(0, 5)}–${vnDate(days[j]).slice(0, 5)}`)
    i = j
  }
  return out.join(', ')
}
