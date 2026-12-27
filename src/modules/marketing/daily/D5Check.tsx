import { addDays, today } from '../../../core/format'
import { isDemo } from '../../../core/supabase'
import { useAsync } from '../../../core/ui'
import { loadDailyData } from './api'
import { ddmm } from './Launches'
import type { DailyData } from './types'

export interface D5Gap { date: string; parts: string[] }

/** Ngày nào số món hoặc số theo giờ không cộng bằng doanh thu kênh (cùng nguồn D5 nên phải bằng nhau). */
export function d5Gaps(data: DailyData): D5Gap[] {
  const days = new Map<string, { net: number; items: number; nItems: number; hours: number }>()
  const at = (branch: string, date: string) => {
    const k = `${date}|${branch}`
    let e = days.get(k)
    if (!e) { e = { net: 0, items: 0, nItems: 0, hours: 0 }; days.set(k, e) }
    return e
  }
  for (const r of data.channels) at(r.branch_id, r.sale_date).net += r.net
  for (const r of data.items) { const e = at(r.branch_id, r.sale_date); e.items += r.revenue; e.nItems++ }
  for (const r of data.hours ?? []) at(r.branch_id, r.sale_date).hours += r.net
  const out = new Map<string, Set<string>>()
  for (const [k, e] of days) {
    const parts = out.get(k.slice(0, 10)) ?? new Set<string>()
    if (Math.abs(e.items - e.net) > Math.max(10, e.nItems)) parts.add('số món') // lệch ≤ 1đ/món là do làm tròn
    if (Math.abs(e.hours - e.net) > Math.abs(e.net) * 0.05 + 10) parts.add('số theo giờ') // script cho phép ≤ 5% không có giờ
    if (parts.size) out.set(k.slice(0, 10), parts)
  }
  return [...out].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, p]) => ({ date, parts: [...p] }))
}

/** Ngày cuối phải có số: hôm qua theo giờ Việt Nam; trước 10h sáng thì hôm kia (D5 về khoảng 8h, dự phòng 9h23). */
export function d5Due(now = new Date()): string {
  const vn = new Date(now.getTime() + 7 * 3600e3)
  return addDays(vn.toISOString().slice(0, 10), vn.getUTCHours() < 10 ? -2 : -1)
}

/** Ngày trong [from, to] không có dòng doanh thu nào: luồng D5 dừng hẳn, hoặc quán nghỉ bán. */
export function d5NoSales(data: DailyData, from: string, to: string): D5Gap[] {
  const has = new Set(data.channels.map((r) => r.sale_date)), out: D5Gap[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) if (!has.has(d)) out.push({ date: d, parts: ['doanh thu (hoặc quán nghỉ)'] })
  return out
}

/** Cảnh báo khi 7 ngày gần nhất chưa lấy đủ dữ liệu D5. Đủ thì không hiện gì. */
export default function D5Check() {
  const d = useAsync(async () => {
    if (isDemo) return []
    // Mốc là ngày theo lịch, không phải ngày mới nhất trên web: luồng D5 dừng hẳn thì vẫn phải báo
    const due = d5Due(), from = addDays(due, -6)
    const data = await loadDailyData(from, today(), '')
    return [...d5NoSales(data, from, due), ...d5Gaps(data)]
  }, [])
  if (d.error) return <div className="alert bad" role="alert"><b>Chưa kiểm được D5 có đủ hay không.</b> Tải lại trang để thử lại.</div>
  if (!d.data?.length) return null
  const by = new Map<string, string[]>()
  for (const g of d.data) for (const p of g.parts) by.set(p, [...(by.get(p) ?? []), ddmm(g.date)])
  return <div className="alert bad" role="alert"><b>D5 chưa lấy đủ:</b> {[...by].map(([p, ds]) => `${p} ngày ${ds.join(', ')}`).join(' · ')}. Biểu đồ dùng các số này sẽ thiếu. Hệ thống tự ghi bù lúc 9h23 và 12h23; sau đó vẫn báo thì xem nhật ký MEM_WEB_SYNC trong Apps Script.</div>
}
