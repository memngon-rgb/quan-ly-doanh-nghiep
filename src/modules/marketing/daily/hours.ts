/**
 * GIỜ BÁN: doanh thu bán lẻ theo giờ trong kỳ, so với kỳ trước, và bản đồ nhiệt thứ × giờ 28 ngày.
 * Nguồn: fin_hourly_sales (Apps Script tính từ giờ trên hoá đơn D5). Hàm thuần, một lượt qua dữ liệu.
 * Mọi "TB/ngày" chia cho số ngày CÓ dữ liệu giờ trong khoảng đó (không phải số ngày lịch),
 * vì có ngày chưa có giờ (file cũ, hoặc Apps Script bỏ qua khi thiếu giờ quá 5%).
 */
import { addDays } from '../../../core/format'
import { channelGroup } from './report'
import type { BuildHourReport, HeatCell, HourPoint, HourReport } from './types'

const SLOTS = [
  { key: 'sang', label: 'Sáng (6–10h)', from: 6, to: 9 },
  { key: 'trua', label: 'Trưa (10–14h)', from: 10, to: 13 },
  { key: 'chieu', label: 'Chiều (14–17h)', from: 14, to: 16 },
  { key: 'toi', label: 'Tối (17–22h)', from: 17, to: 21 },
]

/** Thứ trong tuần của 'YYYY-MM-DD': 1 = T2 … 7 = CN (tính theo UTC để khỏi lệch múi giờ). */
function dowOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  const js = new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0 = CN
  return js === 0 ? 7 : js
}

const empty = (): HourReport => ({
  hasData: false, days: 0, firstHour: 6, lastHour: 21, points: [], peaks: [], heat: [], heatMax: 0, slots: [],
})

export const buildHourReport: BuildHourReport = (hours, period) => {
  if (!hours?.length) return empty()
  const heatFrom = addDays(period.to, -27)
  const isB2B = new Map<string, boolean>()

  const curNet = new Array<number>(24).fill(0)
  const curOrd = new Array<number>(24).fill(0)
  const prevNet = new Array<number>(24).fill(0)
  const allNet = new Array<number>(24).fill(0)      // cur ∪ prev ∪ heat, mỗi dòng tính một lần
  const heatSum = new Map<number, number>()          // dow*24 + hour → tổng
  const curDays = new Set<string>(); const prevDays = new Set<string>()
  const heatDays = new Set<string>()

  for (const r of hours) {
    const d = r.sale_date
    const inCur = d >= period.from && d <= period.to
    const inPrev = d >= period.prevFrom && d <= period.prevTo
    const inHeat = d >= heatFrom && d <= period.to
    if (!inCur && !inPrev && !inHeat) continue
    // ngày có dữ liệu giờ = có bất kỳ dòng nào (kể cả B2B)
    if (inCur) curDays.add(d)
    if (inPrev) prevDays.add(d)
    if (inHeat) heatDays.add(d)

    let b2b = isB2B.get(r.channel)
    if (b2b === undefined) { b2b = channelGroup(r.channel).isB2B; isB2B.set(r.channel, b2b) }
    if (b2b) continue
    const h = Number(r.hour)
    if (!(h >= 0 && h <= 23)) continue
    const net = Number(r.net) || 0
    const ord = Number(r.orders) || 0
    allNet[h] += net
    if (inCur) { curNet[h] += net; curOrd[h] += ord }
    if (inPrev) prevNet[h] += net
    if (inHeat) { const k = dowOf(d) * 24 + h; heatSum.set(k, (heatSum.get(k) ?? 0) + net) }
  }

  if (!curDays.size) return empty()

  // Khoảng giờ có bán đáng kể (> 0,5% tổng của cả ba khoảng)
  const allTotal = allNet.reduce((a, b) => a + b, 0)
  let firstHour = -1; let lastHour = -1
  for (let h = 0; h < 24; h++) {
    if (allTotal > 0 && allNet[h] > allTotal * 0.005) { if (firstHour < 0) firstHour = h; lastHour = h }
  }
  if (firstHour < 0) { firstHour = 6; lastHour = 21 }

  const nCur = curDays.size; const nPrev = prevDays.size
  const curTotal = curNet.reduce((a, b) => a + b, 0)

  const points: HourPoint[] = []
  for (let h = firstHour; h <= lastHour; h++) {
    points.push({
      hour: h,
      cur: curNet[h] / nCur,
      prev: nPrev ? prevNet[h] / nPrev : null,
      curOrders: curOrd[h] / nCur,
      share: curTotal > 0 ? curNet[h] / curTotal : 0,
    })
  }

  const peaks = curNet
    .map((v, hour) => ({ hour, share: curTotal > 0 ? v / curTotal : 0 }))
    .filter((p) => p.share > 0)
    .sort((a, b) => b.share - a.share || a.hour - b.hour)
    .slice(0, 3)

  // Bản đồ nhiệt: TB mỗi ô trên số ngày CÓ dữ liệu của thứ đó trong 28 ngày đến `to`
  const daysPerDow = new Array<number>(8).fill(0)
  heatDays.forEach((d) => { daysPerDow[dowOf(d)]++ })
  const heat: HeatCell[] = []; let heatMax = 0
  for (let dow = 1; dow <= 7; dow++) {
    for (let h = firstHour; h <= lastHour; h++) {
      const n = daysPerDow[dow]
      const avg = n ? (heatSum.get(dow * 24 + h) ?? 0) / n : 0
      if (avg > heatMax) heatMax = avg
      heat.push({ dow, hour: h, avg })
    }
  }

  // Khung giờ (theo thứ tự trong ngày); "Khác" chỉ khi có số
  const slot = (key: string, label: string, inSlot: (h: number) => boolean) => {
    let c = 0; let p = 0
    for (let h = 0; h < 24; h++) if (inSlot(h)) { c += curNet[h]; p += prevNet[h] }
    const cur = c / nCur
    const prev = nPrev ? p / nPrev : null
    return { key, label, cur, prev, pct: prev != null && prev > 0 ? (cur - prev) / prev : null }
  }
  const slots = SLOTS.map((s) => slot(s.key, s.label, (h) => h >= s.from && h <= s.to))
  const other = slot('khac', 'Khác', (h) => h < 6 || h > 21)
  if (other.cur !== 0 || (other.prev ?? 0) !== 0) slots.push(other)

  return { hasData: true, days: nCur, firstHour, lastHour, points, peaks, heat, heatMax, slots }
}
