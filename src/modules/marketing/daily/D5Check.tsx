import { addDays } from '../../../core/format'
import { isDemo } from '../../../core/supabase'
import { useAsync } from '../../../core/ui'
import { latestSaleDate, loadDailyData } from './api'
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

/** Cảnh báo khi 7 ngày gần nhất chưa lấy đủ dữ liệu D5. Đủ thì không hiện gì. */
export default function D5Check() {
  const d = useAsync(async () => {
    const to = isDemo ? null : await latestSaleDate()
    return to ? d5Gaps(await loadDailyData(addDays(to, -6), to, '')) : []
  }, [])
  if (!d.data?.length) return null
  const by = new Map<string, string[]>()
  for (const g of d.data) for (const p of g.parts) by.set(p, [...(by.get(p) ?? []), ddmm(g.date)])
  return <div className="alert bad" role="alert"><b>D5 chưa lấy đủ:</b> {[...by].map(([p, ds]) => `${p} ngày ${ds.join(', ')}`).join(' · ')}. Biểu đồ dùng các số này sẽ thiếu. Xem nhật ký chạy MEM_WEB_SYNC trong Apps Script.</div>
}
