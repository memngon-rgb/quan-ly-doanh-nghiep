import { addDays } from '../../../core/format'
import type {
  BuildDailyReport, ChannelDay, ChannelGroup, Compare, DailyReport, DayPoint, Forecast, Level, SegmentRow,
} from './types'

/* ------------------------------------------------------------ gộp nhóm kênh */

/** Chuẩn hoá tên kênh thô: bỏ khoảng trắng thừa, viết hoa, '_' → ' ', bỏ dấu chấm/ký tự cuối. */
function normChannel(raw: string): string {
  return (raw ?? '')
    .normalize('NFC')
    .trim()
    .toUpperCase()
    .replace(/_/g, ' ')
    .replace(/[\s.,;:!?\-–—/\\|*#]+$/u, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const titleCase = (s: string) =>
  s.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_m, sp: string, c: string) => sp + c.toUpperCase())

/** Tên kênh thay cho 'B2B' khi muốn tính B2B như một kênh bình thường (xem asChannelB2B). */
export const B2B_AS_CHANNEL = 'B2B (GỘP)'

/** Đổi dòng B2B (kênh và món) thành kênh thường để mọi phép tính gồm luôn B2B. Không đổi dữ liệu gốc. */
export function withB2BAsChannel<T extends { channels: { channel: string }[]; items: { source: string }[]; hours?: { channel: string }[] }>(data: T): T {
  const cache = new Map<string, boolean>()
  const isB = (c: string) => { let v = cache.get(c); if (v === undefined) { v = channelGroup(c ?? '').isB2B; cache.set(c, v) } return v }
  return {
    ...data,
    channels: data.channels.map((r) => (isB(r.channel) ? { ...r, channel: B2B_AS_CHANNEL } : r)),
    items: data.items.map((r) => (isB(r.source) ? { ...r, source: B2B_AS_CHANNEL } : r)),
    hours: data.hours?.map((r) => (isB(r.channel) ? { ...r, channel: B2B_AS_CHANNEL } : r)),
  }
}

/** Gộp tên kênh thô của iPOS thành nhóm kênh để báo cáo. */
export const channelGroup: ChannelGroup = (raw) => {
  const n = normChannel(raw)
  const g = (key: string, label: string, isB2B = false) => ({ key, label, isB2B })
  // Dòng B2B đã được "gộp như một kênh" (bật Gồm B2B trên trang): vào mọi tổng/so sánh như kênh thường
  if (n === B2B_AS_CHANNEL) return g('b2b', 'B2B', false)
  if (n === 'B2B' || n.startsWith('B2B ')) return g('b2b', 'B2B', true)
  if (n.startsWith('TẠI CHỖ')) return g('tai_cho', 'Tại chỗ')
  if (n.startsWith('MANG VỀ')) return g('mang_ve', 'Mang về')
  if (n.startsWith('GRAB')) return g('grab', 'Grab')
  if (n.startsWith('SHOPEEFOOD') || n.startsWith('SHOPEE FOOD')) return g('shopeefood', 'ShopeeFood')
  if (n.startsWith('BEFOOD') || n === 'BE') return g('be', 'Be')
  if (n.startsWith('XANH SM')) return g('xanh_sm', 'Xanh SM')
  if (n.startsWith('HOTLINE')) return g('hotline', 'Hotline')
  return g(n.toLowerCase() || 'khac', n ? titleCase(n) : 'Khác')
}

/* ------------------------------------------------------------ thống kê nhỏ */

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

/** Độ lệch chuẩn mẫu (n-1). */
function sd(xs: number[]): number | null {
  if (xs.length < 2) return null
  const m = xs.reduce((a, b) => a + b, 0) / xs.length
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1))
}

type Series = Map<string, number> // ngày → giá trị, chỉ những ngày có số

/** Các giá trị có mặt ở D-7k, k = 1..n. */
function sameWeekdayVals(s: Series, date: string, n: number): number[] {
  const out: number[] = []
  for (let k = 1; k <= n; k++) {
    const v = s.get(addDays(date, -7 * k))
    if (v != null) out.push(v)
  }
  return out
}

function levelOf(pctV: number | null, z: number | null, samples: number): Level {
  if (samples < 2) return 'unknown'
  // z chỉ được nâng mức khi % lệch cũng đáng kể (ngày vốn ổn định thì −6% đã là z ≤ −2, chưa đáng báo động)
  if ((pctV != null && pctV <= -0.2) || (z != null && z <= -2 && pctV != null && pctV <= -0.1)) return 'alarm'
  if ((pctV != null && pctV <= -0.1) || (z != null && z <= -1 && pctV != null && pctV <= -0.05)) return 'watch'
  if (pctV != null && pctV >= 0.1) return 'good'
  return 'ok'
}

/** So sánh giá trị ngày D với hôm trước, cùng thứ tuần trước, TB cùng thứ 4 tuần, TB 28 ngày.
 *  D không có trong chuỗi → value 0, không đánh giá (unknown). */
function compare(s: Series, date: string): Compare {
  const has = s.has(date)
  const value = s.get(date) ?? 0
  const sw4 = sameWeekdayVals(s, date, 4)
  const sameWeekdayAvg = mean(sw4)
  const last28: number[] = []
  for (let k = 1; k <= 28; k++) {
    const v = s.get(addDays(date, -k))
    if (v != null) last28.push(v)
  }
  let pctV: number | null = null
  let z: number | null = null
  if (has) {
    if (sameWeekdayAvg != null && sameWeekdayAvg !== 0) pctV = (value - sameWeekdayAvg) / sameWeekdayAvg
    const sw8 = sameWeekdayVals(s, date, 8)
    const d = sd(sw8)
    if (sw8.length >= 4 && d != null && d > 0) z = (value - (mean(sw8) as number)) / d
  }
  return {
    value,
    prevDay: s.get(addDays(date, -1)) ?? null,
    sameWeekdayLastWeek: s.get(addDays(date, -7)) ?? null,
    sameWeekdayAvg,
    avg28: mean(last28),
    pctVsSameWeekdayAvg: pctV,
    z,
    level: has ? levelOf(pctV, z, sw4.length) : 'unknown',
  }
}

/* ------------------------------------------------------------ chỉ mục dữ liệu */

interface Agg { net: number; orders: number }
const bump = <K>(m: Map<K, Agg>, k: K, r: ChannelDay) => {
  const a = m.get(k)
  if (a) { a.net += r.net || 0; a.orders += r.orders || 0 } else m.set(k, { net: r.net || 0, orders: r.orders || 0 })
}

const netSeries = (m: Map<string, Agg>): Series => new Map([...m].map(([d, a]) => [d, a.net]))
const ordSeries = (m: Map<string, Agg>): Series => new Map([...m].map(([d, a]) => [d, a.orders]))
function aovSeries(m: Map<string, Agg>): Series {
  const s: Series = new Map()
  for (const [d, a] of m) if (a.orders > 0) s.set(d, a.net / a.orders)
  return s
}

const WEEKDAYS = ['Chủ nhật', 'thứ Hai', 'thứ Ba', 'thứ Tư', 'thứ Năm', 'thứ Sáu', 'thứ Bảy']
function weekday(s: string): number {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d).getDay()
}

/* ------------------------------------------------------------ dự báo D+1 */

function buildForecast(retail: Series, date: string): Forecast | null {
  const target = addDays(date, 1)
  // 4 ngày cùng thứ với D+1 gần nhất (≤ D) có dữ liệu, tìm lùi tối đa 8 tuần
  const samples: number[] = []
  for (let k = 1; k <= 8 && samples.length < 4; k++) {
    const v = retail.get(addDays(target, -7 * k))
    if (v != null) samples.push(v)
  }
  if (samples.length < 2) return null
  const base = mean(samples) as number

  // Xu hướng: TB/ngày của 7 ngày gần nhất so với TB/ngày của 3 tuần trước đó.
  // Dùng TB/ngày thay cho tổng để tuần thiếu 1–2 ngày không kéo lệch.
  const weeks: { sum: number; n: number }[] = []
  for (let w = 0; w < 4; w++) {
    let sum = 0, n = 0
    for (let i = 0; i < 7; i++) {
      const v = retail.get(addDays(date, -(w * 7 + i)))
      if (v != null) { sum += v; n++ }
    }
    weeks.push({ sum, n })
  }
  let trend = 1
  let trendOk = false
  if (weeks.every((w) => w.n >= 5)) {
    const cur = weeks[0].sum / weeks[0].n
    const prev = (weeks[1].sum / weeks[1].n + weeks[2].sum / weeks[2].n + weeks[3].sum / weeks[3].n) / 3
    if (prev > 0) {
      trend = Math.min(1.15, Math.max(0.85, cur / prev))
      trendOk = true
    }
  }
  const expected = base * trend
  const band = Math.max(sd(samples) ?? 0, expected * 0.05)
  const wd = WEEKDAYS[weekday(target)]
  const tp = Math.round((trend - 1) * 100)
  const basis = trendOk
    ? `TB ${samples.length} ${wd} gần nhất × xu hướng 7 ngày (${tp >= 0 ? '+' : ''}${tp}%)`
    : `TB ${samples.length} ${wd} gần nhất (chưa đủ dữ liệu 4 tuần để tính xu hướng)`
  return { date: target, expected, low: Math.max(0, expected - band), high: expected + band, basis }
}

/* ------------------------------------------------------------ báo cáo ngày */

function segmentRow(key: string, label: string, days: Map<string, Agg>, date: string, retailNet: number): SegmentRow {
  const net = compare(netSeries(days), date)
  const orders = compare(ordSeries(days), date)
  // Kênh/chi nhánh nhỏ (dưới 3% doanh thu và lệch dưới 500k) dao động % rất lớn nhưng không đáng báo động
  const contrib = net.sameWeekdayAvg != null && days.has(date) ? net.value - net.sameWeekdayAvg : null
  const small = retailNet > 0 && Math.max(net.value, net.sameWeekdayAvg ?? 0) < 0.03 * retailNet && Math.abs(contrib ?? 0) < 500_000
  if (small && (net.level === 'alarm' || net.level === 'watch')) net.level = 'ok'
  if (small && (orders.level === 'alarm' || orders.level === 'watch')) orders.level = 'ok'
  return {
    key, label, net, orders,
    aov: orders.value > 0 ? net.value / orders.value : null,
    share: retailNet > 0 ? net.value / retailNet : 0,
    contribution: net.sameWeekdayAvg != null && days.has(date) ? net.value - net.sameWeekdayAvg : null,
  }
}

/** Dựng báo cáo kinh doanh ngày D từ dữ liệu kênh (đã lọc theo chi nhánh nếu cần). */
export const buildDailyReport: BuildDailyReport = (data, date, branchNames) => {
  // Chỉ mục: một vòng qua dữ liệu
  const retailDays = new Map<string, Agg>()                 // ngày → tổng bán lẻ
  const b2bDays = new Map<string, Agg>()                    // ngày → B2B
  const chanDays = new Map<string, Map<string, Agg>>()      // nhóm kênh → ngày → số
  const chanLabel = new Map<string, string>()
  const branchDays = new Map<string, Map<string, Agg>>()    // chi nhánh → ngày → bán lẻ
  const groupCache = new Map<string, ReturnType<ChannelGroup>>()

  // So sánh cùng mặt bằng: chỉ tính chi nhánh còn hoạt động (có số ở D hoặc 7 ngày trước).
  // Chi nhánh đã ngưng (vd Nguyễn Trãi từ 12/2026) không được kéo TB lịch sử lên.
  const from7 = addDays(date, -7)
  const active = new Set<string>()
  for (const r of data.channels) if (r.sale_date >= from7 && r.sale_date <= date) active.add(r.branch_id)

  for (const r of data.channels) {
    if (!active.has(r.branch_id)) continue
    let g = groupCache.get(r.channel)
    if (!g) { g = channelGroup(r.channel); groupCache.set(r.channel, g) }
    const d = r.sale_date
    if (g.isB2B) { bump(b2bDays, d, r); continue }
    bump(retailDays, d, r)
    let cm = chanDays.get(g.key)
    if (!cm) { cm = new Map(); chanDays.set(g.key, cm); chanLabel.set(g.key, g.label) }
    bump(cm, d, r)
    let bm = branchDays.get(r.branch_id)
    if (!bm) { bm = new Map(); branchDays.set(r.branch_id, bm) }
    bump(bm, d, r)
  }

  const hasData = retailDays.has(date)
  const retailNetS = netSeries(retailDays)
  const retail = {
    net: compare(retailNetS, date),
    orders: compare(ordSeries(retailDays), date),
    aov: compare(aovSeries(retailDays), date),
  }
  const retailNet = retail.net.value

  // B2B: đơn lẻ tẻ → ngày bán lẻ có số mà không có B2B thì tính 0
  const b2bToday = b2bDays.get(date)
  const b2bHist: number[] = []
  for (let k = 1; k <= 28; k++) {
    const d = addDays(date, -k)
    if (retailDays.has(d)) b2bHist.push(b2bDays.get(d)?.net ?? 0)
  }
  const b2b = { net: b2bToday?.net ?? 0, orders: b2bToday?.orders ?? 0, avg28: mean(b2bHist) }

  // Kênh: ngày phạm vi có số mà nhóm kênh không có dòng → 0 cho nhóm đó
  const channels: SegmentRow[] = []
  for (const [key, raw] of chanDays) {
    const filled = new Map<string, Agg>()
    for (const d of retailDays.keys()) filled.set(d, raw.get(d) ?? { net: 0, orders: 0 })
    let recent = 0
    for (let k = 0; k <= 28; k++) recent += Math.abs(raw.get(addDays(date, -k))?.net ?? 0)
    if (recent === 0) continue // không bán ở D và 28 ngày trước → ẩn
    channels.push(segmentRow(key, chanLabel.get(key) as string, filled, date, retailNet))
  }
  channels.sort((a, b) => b.net.value - a.net.value)

  // Chi nhánh: ngày không có dòng = thiếu (đóng cửa/chưa đổ), không phải 0
  const branches: SegmentRow[] = []
  for (const [id, days] of branchDays) {
    let live = days.has(date)
    for (let k = 1; k <= 7 && !live; k++) live = days.has(addDays(date, -k))
    if (!live) continue // chỉ có B2B gần đây → bỏ khỏi bảng bán lẻ
    branches.push(segmentRow(id, branchNames.get(id) ?? 'Chi nhánh', days, date, retailNet))
  }
  branches.sort((a, b) => b.net.value - a.net.value)

  // Chuỗi 28 ngày để vẽ
  const series: DayPoint[] = []
  for (let k = 27; k >= 0; k--) {
    const d = addDays(date, -k)
    series.push({
      date: d,
      retail: retailDays.get(d)?.net ?? 0,
      b2b: b2bDays.get(d)?.net ?? 0,
      orders: retailDays.get(d)?.orders ?? 0,
      sameWeekdayAvg: mean(sameWeekdayVals(retailNetS, d, 4)),
    })
  }

  // Không có số bán lẻ ngày D → giữ khung, bỏ phần chi tiết
  const report: DailyReport = {
    date, hasData, retail, b2b,
    channels: hasData ? channels : [],
    branches: hasData ? branches : [],
    series,
    forecast: hasData ? buildForecast(retailNetS, date) : null,
  }
  return report
}
