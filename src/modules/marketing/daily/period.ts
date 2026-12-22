/**
 * Kỳ báo cáo Ngày / Tuần / Tháng cho Báo cáo kinh doanh (Marketing).
 * Chỉ tính toán thuần (không gọi API). Doanh thu là doanh thu THUẦN bán lẻ (mọi kênh trừ B2B);
 * nếu dữ liệu đã qua withB2BAsChannel thì B2B là một kênh thường và mọi tổng gồm luôn B2B (revLabel = 'Doanh thu').
 *
 * Nguyên tắc so sánh:
 *  - Chỉ tính chi nhánh còn hoạt động (có số trong 7 ngày đến `to`), như report.ts.
 *  - Kỳ so sánh thiếu ngày (vd đầu dữ liệu 01/10) được quy về TB/ngày × số ngày có số của kỳ đang xem;
 *    kỳ so sánh có dưới 50% số ngày thì coi như không có.
 *  - Kỳ ngày cho đúng số và mức của buildDailyReport.
 */
import { addDays, monthRange, num, pct, short, shiftMonth } from '../../../core/format'
import { B2B_AS_CHANNEL, buildDailyReport, channelGroup } from './report'
import { buildProductReport, withoutStopped } from './products'
import type {
  BuildPeriodProducts, BuildPeriodReport, BuildShortInsights, ChannelDay, ChannelGroup, CumPoint, DailyReport,
  ItemDay, LaunchResult, Level, MakePeriod, Period, PeriodCompare, PeriodReport, PeriodSegment, ProductClass,
  ProductReport, ProductRow, ShortInsight, WeekTotal, WeekdayPoint,
} from './types'

/* ================================================================ ngày tháng */

const WD = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7']
const WD_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
const MINUS = '−'

/** 0 = Chủ nhật … 6 = Thứ 7 (giờ máy, không qua UTC). */
function dow(s: string): number {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d).getDay()
}
const ddmm = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}`
const dayOfMonth = (s: string) => Number(s.slice(8, 10))
/** Số ngày từ a đến b, tính cả hai đầu (b ≥ a). */
function span(a: string, b: string): number {
  const [y1, m1, d1] = a.split('-').map(Number)
  const [y2, m2, d2] = b.split('-').map(Number)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000) + 1
}
const mondayOf = (s: string) => addDays(s, -((dow(s) + 6) % 7))
const minS = (a: string, b: string) => (a < b ? a : b)

export const makePeriod: MakePeriod = (mode, date) => {
  const D = date
  const wd = WD[dow(D)]
  if (mode === 'day') {
    return {
      mode, from: D, to: D, days: 1,
      label: `${wd} ${ddmm(D)}`,
      prevFrom: addDays(D, -7), prevTo: addDays(D, -7), prevLabel: 'cùng thứ tuần trước',
      avgLabel: `TB 4 ${wd.toLowerCase()}`,
    }
  }
  if (mode === 'week') {
    const from = mondayOf(D)
    const days = span(from, D)
    const sun = addDays(from, 6)
    const label = `Tuần ${ddmm(from)}–${ddmm(sun)}` + (D === sun ? '' : ` (đến ${wd.toLowerCase()})`)
    return {
      mode, from, to: D, days, label,
      prevFrom: addDays(from, -7), prevTo: addDays(D, -7), prevLabel: 'tuần trước',
      avgLabel: 'TB 4 tuần',
    }
  }
  const ym = D.slice(0, 7)
  const { from, to: monthEnd } = monthRange(ym)
  const days = dayOfMonth(D)
  const prevYm = shiftMonth(ym, -1)
  const pr = monthRange(prevYm)
  const full = D === monthEnd
  const [y, m] = ym.split('-').map(Number)
  return {
    mode, from, to: D, days,
    label: `Tháng ${m}/${y}` + (full ? '' : ` (1–${days})`),
    prevFrom: pr.from, prevTo: minS(addDays(pr.from, days - 1), pr.to),
    prevLabel: `${full ? '' : 'cùng kỳ '}tháng ${Number(prevYm.slice(5, 7))}`,
    avgLabel: 'TB 3 tháng',
  }
}

/** Các kỳ dùng để tính TB: ngày = 4 ngày cùng thứ, tuần = 4 tuần, tháng = 3 tháng (cùng khoảng ngày). */
function avgWindows(P: Period): [string, string][] {
  const out: [string, string][] = []
  if (P.mode === 'day') for (let k = 1; k <= 4; k++) { const d = addDays(P.to, -7 * k); out.push([d, d]) }
  else if (P.mode === 'week') for (let k = 1; k <= 4; k++) out.push([addDays(P.from, -7 * k), addDays(P.to, -7 * k)])
  else for (let k = 1; k <= 3; k++) {
    const r = monthRange(shiftMonth(P.from.slice(0, 7), -k))
    out.push([r.from, minS(addDays(r.from, P.days - 1), r.to)])
  }
  return out
}

/* ================================================================ chỉ mục dữ liệu */

interface Agg { net: number; orders: number }
type DayMap = Map<string, Agg>
const fin = (n: number) => (Number.isFinite(n) ? n : 0)
function bump(m: DayMap, d: string, r: ChannelDay) {
  const a = m.get(d)
  if (a) { a.net += fin(r.net); a.orders += fin(r.orders) } else m.set(d, { net: fin(r.net), orders: fin(r.orders) })
}
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
const change = (v: number, base: number | null) => (base != null && base > 0 ? (v - base) / base : null)

interface Win { net: number; orders: number; have: number; span: number }
/** Tổng trong [from, to] trên các ngày `cover` có số (ngày không có trong cover = thiếu). */
function win(m: DayMap, cover: Set<string>, from: string, to: string): Win {
  let net = 0, orders = 0, have = 0
  const n = from <= to ? span(from, to) : 0
  for (let i = 0, d = from; i < n; i++, d = addDays(d, 1)) {
    if (!cover.has(d)) continue
    have++
    const a = m.get(d)
    if (a) { net += a.net; orders += a.orders }
  }
  return { net, orders, have, span: n }
}

interface Trio { net: PeriodCompare; orders: PeriodCompare; aov: PeriodCompare }

function levelPeriod(p: number | null): Level {
  if (p == null) return 'unknown'
  if (p <= -0.15) return 'alarm'
  if (p <= -0.07) return 'watch'
  if (p >= 0.07) return 'good'
  return 'ok'
}

/** So sánh kỳ đang xem với kỳ trước và TB các kỳ trước. Kỳ so sánh quy về số ngày có số của kỳ đang xem. */
function compareTrio(m: DayMap, cover: Set<string>, P: Period, avgW: [string, string][]): Trio & { curHave: number; avgN: number } {
  const cur = win(m, cover, P.from, P.to)
  const target = cur.have > 0 ? cur.have : P.days
  const scaled = (w: Win) => (w.have > 0 && w.have >= 0.5 * w.span ? { net: (w.net / w.have) * target, orders: (w.orders / w.have) * target, aov: w.orders > 0 ? w.net / w.orders : null } : null)
  const prev = scaled(win(m, cover, P.prevFrom, P.prevTo))
  const avgs = avgW.map(([a, b]) => scaled(win(m, cover, a, b))).filter((x): x is NonNullable<typeof x> => x != null)
  const has = cur.have > 0
  const mk = (value: number, pv: number | null, av: number | null): PeriodCompare => {
    const pctAvg = has ? change(value, av) : null
    return { value, prev: pv, pctPrev: has ? change(value, pv) : null, avg: av, pctAvg, level: has ? levelPeriod(pctAvg) : 'unknown' }
  }
  const aovVals = avgs.map((a) => a.aov).filter((x): x is number => x != null)
  return {
    curHave: cur.have,
    avgN: avgs.length,
    net: mk(cur.net, prev?.net ?? null, mean(avgs.map((a) => a.net))),
    orders: mk(cur.orders, prev?.orders ?? null, mean(avgs.map((a) => a.orders))),
    aov: mk(cur.orders > 0 ? cur.net / cur.orders : 0, prev?.aov ?? null, mean(aovVals)),
  }
}

/** Chi nhánh còn hoạt động: có số trong 7 ngày đến D (như report.ts). */
function activeBranches(channels: ChannelDay[], D: string): Set<string> {
  const from7 = addDays(D, -7)
  const active = new Set<string>()
  for (const r of channels) if (r.sale_date >= from7 && r.sale_date <= D) active.add(r.branch_id)
  return active
}

/* ================================================================ buildPeriodReport */

export const buildPeriodReport: BuildPeriodReport = (data, mode, date, branchNames) => {
  let P = makePeriod(mode, date)
  const D = P.to
  let avgW = avgWindows(P)

  const active = activeBranches(data.channels, D)

  const retailDays: DayMap = new Map()
  const b2bDays: DayMap = new Map()
  const chanDays = new Map<string, DayMap>()      // kênh: theo DOANH SỐ (gross)
  const chanNetDays = new Map<string, DayMap>()   // kênh: thực nhận (net)
  const chanLabel = new Map<string, string>()
  const branchDays = new Map<string, DayMap>()
  const groupCache = new Map<string, ReturnType<ChannelGroup>>()
  for (const r of data.channels) {
    if (!active.has(r.branch_id)) continue
    let g = groupCache.get(r.channel)
    if (!g) { g = channelGroup(r.channel); groupCache.set(r.channel, g) }
    if (g.isB2B) { bump(b2bDays, r.sale_date, r); continue }
    bump(retailDays, r.sale_date, r)
    let cm = chanDays.get(g.key)
    if (!cm) { cm = new Map(); chanDays.set(g.key, cm); chanNetDays.set(g.key, new Map()); chanLabel.set(g.key, g.label) }
    // gross thiếu (dữ liệu cũ) → coi như bằng net
    bump(cm, r.sale_date, { ...r, net: Number.isFinite(r.gross) && r.gross > 0 ? r.gross : r.net })
    bump(chanNetDays.get(g.key) as DayMap, r.sale_date, r)
    let bm = branchDays.get(r.branch_id)
    if (!bm) { bm = new Map(); branchDays.set(r.branch_id, bm) }
    bump(bm, r.sale_date, r)
  }
  const retailCover = new Set(retailDays.keys())

  // Tuần/tháng mà ngày `to` chưa có số (vd hôm nay): so sánh đến ngày cuối có số, để kỳ so sánh
  // không gồm thêm ngày khác thứ (thứ 7, CN bán khác hẳn ngày thường).
  if (mode !== 'day' && !retailCover.has(D)) {
    let last = ''
    for (let d = D; d >= P.from; d = addDays(d, -1)) if (retailCover.has(d)) { last = d; break }
    if (last) { P = makePeriod(mode, last); avgW = avgWindows(P) }
  }

  const tot = compareTrio(retailDays, retailCover, P, avgW)
  const hasData = tot.curHave > 0
  // Nhãn TB nói đúng số kỳ thật có số (vd dữ liệu kênh mới có từ 01/10 → tháng 12 chỉ có TB 2 tháng)
  if (mode !== 'day' && tot.avgN > 0 && tot.avgN < avgW.length) {
    P = { ...P, avgLabel: `TB ${tot.avgN} ${mode === 'week' ? 'tuần' : 'tháng'}` }
  }
  const retail: Trio = { net: tot.net, orders: tot.orders, aov: tot.aov }
  const retailNet = retail.net.value

  // Kỳ ngày: mức đánh giá lấy đúng từ report.ts (có thêm độ lệch chuẩn z)
  const daily: DailyReport | null = mode === 'day' ? buildDailyReport(data, D, branchNames) : null
  if (daily) {
    retail.net.level = daily.retail.net.level
    retail.orders.level = daily.retail.orders.level
    retail.aov.level = daily.retail.aov.level
  }

  const b2bW = win(b2bDays, new Set(b2bDays.keys()), P.from, P.to)
  const b2b = { net: b2bW.net, orders: b2bW.orders }

  // Ngưỡng "nhỏ, không đáng báo động": 500k mỗi ngày của kỳ, tối đa 3 tr
  const smallAbs = Math.min(500_000 * P.days, 3_000_000)
  const segment = (key: string, label: string, m: DayMap, cover: Set<string>, dailyRow: DailyReport['channels'][number] | undefined): PeriodSegment => {
    const t = compareTrio(m, cover, P, avgW)
    const net = t.net
    const base = net.avg ?? net.prev
    const contribution = t.curHave > 0 && base != null ? net.value - base : null
    if (dailyRow) net.level = dailyRow.net.level
    else {
      const small = retailNet > 0 && Math.max(net.value, base ?? 0) < 0.03 * retailNet && Math.abs(contribution ?? 0) < smallAbs
      if (small && (net.level === 'alarm' || net.level === 'watch')) net.level = 'ok'
    }
    return {
      key, label, net,
      orders: t.orders.value,
      aov: t.orders.value > 0 ? net.value / t.orders.value : null,
      share: retailNet > 0 ? net.value / retailNet : 0,
      contribution,
    }
  }

  const channels: PeriodSegment[] = []
  const recentFrom = addDays(P.from, -28)
  for (const [key, m] of chanDays) {
    let recent = 0
    for (const [d, a] of m) if (d >= recentFrom && d <= D) recent += Math.abs(a.net)
    if (recent === 0) continue
    channels.push(segment(key, chanLabel.get(key) as string, m, retailCover, undefined))
  }
  // Kênh đo theo doanh số: tỉ trọng tính trên tổng doanh số các kênh; kỳ ngày dùng ngưỡng ngày (±10%/−20%)
  const grossTotal = channels.reduce((a, c) => a + c.net.value, 0)
  for (const c of channels) {
    const recv = win(chanNetDays.get(c.key) as DayMap, retailCover, P.from, P.to).net
    c.received = recv
    c.feeRate = c.net.value > 0 ? 1 - recv / c.net.value : null
    c.share = grossTotal > 0 ? c.net.value / grossTotal : 0
    if (mode === 'day') {
      const pa = c.net.pctAvg ?? c.net.pctPrev
      c.net.level = pa == null ? 'unknown' : pa <= -0.2 ? 'alarm' : pa <= -0.1 ? 'watch' : pa >= 0.1 ? 'good' : 'ok'
    }
    // Kênh < 3% doanh số (cả kỳ này lẫn mốc so sánh): dao động vài đơn là lệch mạnh, không báo động
    const base = c.net.avg ?? c.net.prev ?? 0
    if (Math.max(c.net.value, base) < 0.03 * grossTotal && (c.net.level === 'alarm' || c.net.level === 'watch')) c.net.level = 'ok'
  }
  channels.sort((a, b) => b.net.value - a.net.value)

  const branches: PeriodSegment[] = []
  for (const [id, m] of branchDays) {
    let live = false
    for (let k = 0; k <= 7 && !live; k++) live = m.has(addDays(D, -k))
    if (!live) continue
    branches.push(segment(id, branchNames.get(id) ?? 'Chi nhánh', m, new Set(m.keys()), daily?.branches.find((b) => b.key === id)))
  }
  branches.sort((a, b) => b.net.value - a.net.value)

  const val = (d: string) => retailDays.get(d)?.net ?? null

  // Theo thứ: tuần chứa `to`
  const mon = mondayOf(D)
  const weekdays: WeekdayPoint[] = []
  for (let i = 0; i < 7; i++) {
    const d = addDays(mon, i)
    const hist: number[] = []
    for (let k = 1; k <= 4; k++) { const v = val(addDays(d, -7 * k)); if (v != null) hist.push(v) }
    weekdays.push({ dow: i + 1, label: WD_SHORT[(i + 1) % 7], date: d, cur: d <= D ? val(d) : null, prev: val(addDays(d, -7)), avg: mean(hist) })
  }

  // Lũy kế trong tháng
  const curM = monthRange(D.slice(0, 7))
  const prevM = monthRange(shiftMonth(D.slice(0, 7), -1))
  let lastCovered = ''
  for (const d of retailCover) if (d <= D && d > lastCovered) lastCovered = d
  let prevHasAny = false
  for (let i = 0; i < prevM.days; i++) if (retailCover.has(addDays(prevM.from, i))) { prevHasAny = true; break }
  const cumulative: CumPoint[] = []
  let cc = 0, cp = 0
  for (let day = 1; day <= curM.days; day++) {
    const d = addDays(curM.from, day - 1)
    cc += val(d) ?? 0
    let prev: number | null = null
    if (prevHasAny && day <= prevM.days) { cp += val(addDays(prevM.from, day - 1)) ?? 0; prev = cp }
    cumulative.push({ day, cur: d <= lastCovered ? cc : null, prev })
  }

  // 12 tuần gần nhất (bỏ các tuần trước khi có dữ liệu)
  let weeks: WeekTotal[] = []
  for (let k = 11; k >= 0; k--) {
    const ws = addDays(mon, -7 * k)
    const w = win(retailDays, retailCover, ws, minS(addDays(ws, 6), D))
    weeks.push({ weekStart: ws, label: ddmm(ws), retail: w.net, days: w.have, perDay: w.have > 0 ? w.net / w.have : 0 })
  }
  const firstWithData = weeks.findIndex((w) => w.days > 0)
  weeks = firstWithData < 0 ? [] : weeks.slice(firstWithData)

  const missingDays: string[] = []
  if (mode !== 'day' && hasData) for (let d = P.from; d <= P.to; d = addDays(d, 1)) if (!retailCover.has(d)) missingDays.push(d)

  return {
    period: P, hasData, retail, b2b, missingDays,
    revLabel: data.channels.some((x) => x.channel === B2B_AS_CHANNEL) ? 'Doanh thu' : 'Bán lẻ',
    channels: hasData ? channels : [],
    branches: hasData ? branches : [],
    weekdays, cumulative, weeks,
  }
}

/* ================================================================ buildPeriodProducts */

const MAX_ITEM_LAG = 3

function retailItems(items: ItemDay[]): ItemDay[] {
  const cache = new Map<string, boolean>()
  return items.filter((r) => {
    let b2b = cache.get(r.source)
    if (b2b === undefined) { b2b = channelGroup(r.source ?? '').isB2B; cache.set(r.source, b2b) }
    return !b2b
  })
}

interface PAcc {
  code: string; name: string; nameDate: string; firstSeen: string
  qtyDay: number; revenueDay: number; qty: number; revenue: number; baseQty: number; baseRev: number
  mix: Map<string, { label: string; rev: number }>
}

export const buildPeriodProducts: BuildPeriodProducts = (data, period) => {
  // Bỏ món của chi nhánh đã ngưng (vd Nguyễn Trãi) để nền so sánh không bị kéo lên.
  // Chưa có dữ liệu kênh gần đây → giữ nguyên toàn bộ món.
  const active = activeBranches(data.channels, period.to)
  const items = active.size ? data.items.filter((r) => active.has(r.branch_id)) : data.items
  if (period.mode === 'day') return buildProductReport({ ...data, items }, period.to)

  const retail = retailItems(items)
  const itemDates = new Set(retail.map((r) => r.sale_date))
  // Dữ liệu món thường về trễ ~1 ngày: cắt kỳ đến ngày món gần nhất (lùi tối đa 3 ngày)
  let lag = 0
  while (lag <= MAX_ITEM_LAG && !itemDates.has(addDays(period.to, -lag))) lag++
  if (lag > MAX_ITEM_LAG) lag = 0
  const to = addDays(period.to, -lag)
  // Kỳ chỉ có ngày chưa có số món (vd thứ Hai) → lùi cả kỳ
  const shift = to >= period.from ? 0 : lag
  const from = addDays(period.from, -shift)
  const n = span(from, to)
  const baseFrom = addDays(period.prevFrom, -shift)
  const baseTo = minS(addDays(baseFrom, n - 1), addDays(period.prevTo, -shift))
  const baseSpan = span(baseFrom, baseTo)

  let curHave = 0, baseHave = 0
  for (const d of itemDates) {
    if (d >= from && d <= to) curHave++
    else if (d >= baseFrom && d <= baseTo) baseHave++
  }
  // Kỳ trước thiếu ngày → quy về TB/ngày × số ngày có số của kỳ đang xem; thiếu quá nửa → không so
  const baseOk = baseHave > 0 && baseHave >= 0.5 * baseSpan
  const baseScale = baseOk ? (curHave > 0 ? curHave : n) / baseHave : 0
  const hasBaseBy = addDays(baseFrom, Math.floor((baseSpan - 1) / 2)) // món phải có mặt từ nửa đầu kỳ trước

  let earliest = ''
  const acc = new Map<string, PAcc>()
  for (const r of retail) {
    if (r.sale_date > to) continue
    if (!earliest || r.sale_date < earliest) earliest = r.sale_date
    let a = acc.get(r.item_code)
    if (!a) {
      a = { code: r.item_code, name: r.item_name ?? r.item_code, nameDate: '', firstSeen: r.sale_date,
        qtyDay: 0, revenueDay: 0, qty: 0, revenue: 0, baseQty: 0, baseRev: 0, mix: new Map() }
      acc.set(r.item_code, a)
    }
    if (r.sale_date < a.firstSeen) a.firstSeen = r.sale_date
    if (r.item_name && r.sale_date >= a.nameDate) { a.name = r.item_name; a.nameDate = r.sale_date }
    const q = fin(r.qty), v = fin(r.revenue)
    if (r.sale_date === to) { a.qtyDay += q; a.revenueDay += v }
    if (r.sale_date >= from) {
      a.qty += q; a.revenue += v
      const g = channelGroup(r.source ?? '')
      const e = a.mix.get(g.key) ?? { label: g.label, rev: 0 }
      e.rev += v; a.mix.set(g.key, e)
    } else if (r.sale_date >= baseFrom && r.sale_date <= baseTo) {
      a.baseQty += q; a.baseRev += v
    }
  }

  const list = [...acc.values()].filter((a) => a.revenue !== 0 || a.baseRev !== 0)
  const total = list.reduce((s, a) => s + Math.max(0, a.revenue), 0)
  list.sort((x, y) => y.revenue - x.revenue || x.code.localeCompare(y.code))

  const hasBase = (a: PAcc) => baseOk && a.firstSeen <= hasBaseBy
  let curWB = 0, baseWB = 0
  for (const a of list) if (hasBase(a)) { curWB += a.revenue; baseWB += a.baseRev * baseScale }
  const chainPct7 = baseWB > 0 ? curWB / baseWB - 1 : null
  const chainF = 1 + (chainPct7 ?? 0)

  const newSince = minS(from, addDays(to, -27))
  const datasetNewAfter = earliest ? addDays(earliest, 7) : ''
  const oldBy = addDays(to, -28)
  const weakQty = Math.max(3, n)
  let cum = 0
  const rows: ProductRow[] = list.map((a) => {
    const hb = hasBase(a)
    const baseQty7 = hb ? a.baseQty * baseScale : null
    const baseRevenue7 = hb ? a.baseRev * baseScale : null
    const pct7 = baseRevenue7 != null && baseRevenue7 > 0 ? (a.revenue - baseRevenue7) / baseRevenue7 : null
    const contribution7 = baseRevenue7 != null ? a.revenue - baseRevenue7 : null
    const rel7 = pct7 != null && chainF > 0 ? (1 + pct7) / chainF - 1 : null
    const share7 = total > 0 ? Math.max(0, a.revenue) / total : 0
    const before = cum
    cum += share7
    const mixTotal = [...a.mix.values()].reduce((s, e) => s + Math.max(0, e.rev), 0)
    const channelMix = [...a.mix.entries()]
      .map(([key, e]) => ({ key, label: e.label, share: mixTotal > 0 ? Math.max(0, e.rev) / mixTotal : 0 }))
      .filter((e) => e.share > 0)
      .sort((x, y) => y.share - x.share)

    let cls: ProductClass = 'normal'
    const soldSomething = a.qty > 0 || a.baseQty > 0
    if (a.firstSeen >= newSince && a.firstSeen > datasetNewAfter) cls = 'new'
    else if (before < 0.8 && (rel7 == null || rel7 > -0.2)) cls = 'core'
    else if (rel7 != null && rel7 >= 0.2 && total > 0 && a.revenue >= 0.01 * total) cls = 'rising'
    else if (rel7 != null && rel7 <= -0.2 && total > 0 && (baseRevenue7 ?? 0) >= 0.01 * total) cls = 'falling'
    else if (before >= 0.95 && a.qty < weakQty && a.firstSeen <= oldBy && soldSomething) cls = 'weak'

    return {
      code: a.code, name: a.name,
      qtyDay: a.qtyDay, revenueDay: a.revenueDay, qty7: a.qty, revenue7: a.revenue,
      baseQty7, baseRevenue7, pct7, rel7, contribution7, share7, cumShare: Math.min(1, cum),
      firstSeen: a.firstSeen, channelMix, cls,
    }
  })

  const ex = (r: ProductRow) => (r.baseRevenue7 == null ? 0 : r.revenue7 - r.baseRevenue7 * chainF)
  return withoutStopped({
    date: to,
    itemsLag: lag > 0,
    chainPct7,
    rows,
    top: rows.slice(0, 10),
    rising: rows.filter((r) => r.cls === 'rising').sort((x, y) => ex(y) - ex(x)).slice(0, 8),
    falling: rows
      .filter((r) => r.cls === 'falling' || (r.cls === 'core' && r.rel7 != null && r.rel7 <= -0.2))
      .sort((x, y) => ex(x) - ex(y)).slice(0, 8),
    weak: rows.filter((r) => r.cls === 'weak').sort((x, y) => x.revenue7 - y.revenue7).slice(0, 10),
    fresh: rows.filter((r) => r.cls === 'new').sort((x, y) => y.revenue7 - x.revenue7),
    stopped: [],
  }, retail, to)
}

/* ================================================================ buildShortInsights */

/** +12% / −8% (làm tròn 1%). */
function sp(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—'
  const r = Math.round(Math.abs(v) * 100) / 100
  if (r === 0) return '0%'
  return `${v > 0 ? '+' : MINUS}${pct(r)}`
}
/** 12% (không dấu, làm tròn 1%). */
const ap = (v: number) => pct(Math.round(Math.abs(v) * 100) / 100)
const amt = (n: number) => short(Math.abs(n))
const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`)
/** Tên món gọn cho tiêu đề: bỏ phần trong ngoặc, cắt ~32 ký tự. */
const shortName = (s: string) => clip(s.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim() || s, 32)

const RANK: Record<Level, number> = { alarm: 0, watch: 1, good: 2, ok: 3, unknown: 4 }
interface Cand extends ShortInsight { impact: number }

export const buildShortInsights: BuildShortInsights = (r, p, launches, hours) => {
  const P = r.period
  if (!r.hasData) {
    return [{
      level: 'unknown',
      title: `Chưa có số liệu bán hàng ${P.label.charAt(0).toLowerCase()}${P.label.slice(1)}`,
      short: 'Dữ liệu iPOS thường về buổi sáng, vui lòng xem lại sau.',
      detail: 'Dữ liệu iPOS thường về vào buổi sáng hôm sau. Nếu đã quá trưa mà chưa có, kiểm tra lại đồng bộ D5.',
    }]
  }

  const { net, orders, aov } = r.retail
  const RL = r.revLabel, rl = RL.toLowerCase()
  const useAvg = net.avg != null
  const vsLabel = useAvg ? P.avgLabel : P.prevLabel
  const gap = useAvg ? net.value - (net.avg as number) : net.prev != null ? net.value - net.prev : null
  const gapPct = useAvg ? net.pctAvg : net.pctPrev
  const bigAbs = Math.min(1_000_000 * P.days, 5_000_000)

  /* (1) Tổng bán lẻ */
  let head: Cand | null = null
  if (gapPct != null) {
    const lv: Level = useAvg ? net.level : 'unknown'
    const strong = (lv !== 'ok' && lv !== 'unknown') || Math.abs(gapPct) >= 0.05
    const rounded = Math.round(Math.abs(gapPct) * 100)
    const title = rounded === 0
      ? `${RL} ngang ${vsLabel}`
      : `${RL} ${gapPct < 0 ? 'thấp' : 'cao'} hơn ${vsLabel} ${ap(gapPct)}`
    const bits = [amt(net.value)]
    if (useAvg) bits.push(`${P.avgLabel} ${amt(net.avg as number)}`)
    if (net.pctPrev != null) bits.push(`${P.prevLabel} ${sp(net.pctPrev)}`)
    bits.push(`${num(orders.value)} đơn (${sp(useAvg ? orders.pctAvg : orders.pctPrev)})`)
    // Tách tăng/giảm thành số đơn và giá trị đơn (chỉ là phân rã số liệu, không phải nguyên nhân)
    const o = useAvg ? orders.pctAvg : orders.pctPrev
    const a = useAvg ? aov.pctAvg : aov.pctPrev
    let driver = ''
    if (o != null && a != null && Math.abs(gapPct) >= 0.03) {
      const down = gapPct < 0
      const oM = down ? -o : o, aM = down ? -a : a
      if (oM > 0 && aM > 0 && Math.abs(o - a) < 0.03) driver = down ? ' Giảm do cả số đơn lẫn giá trị đơn.' : ' Tăng nhờ cả số đơn lẫn giá trị đơn.'
      else if (oM >= aM) driver = down ? ' Giảm chủ yếu do ít đơn hơn.' : ' Tăng chủ yếu nhờ nhiều đơn hơn.'
      else driver = down ? ' Giảm chủ yếu do giá trị đơn thấp hơn.' : ' Tăng chủ yếu nhờ giá trị đơn cao hơn.'
    }
    const detail = `${P.label}: ${rl} ${amt(net.value)}, ${num(orders.value)} đơn, TB ${amt(aov.value)}/đơn. ` +
      `So ${vsLabel}: doanh thu ${sp(gapPct)}, số đơn ${sp(o)}, giá trị đơn ${sp(a)}.${driver}`
    head = { level: lv, title: clip(title, 60), short: clip(bits.join(' · '), 90), detail, impact: Math.abs(gap ?? 0) }
    if (!strong) head = { ...head, level: lv === 'unknown' ? 'unknown' : 'ok' }
    if (!strong) head.impact = -1 // chỉ dùng khi không còn ý nào khác
  }

  const cands: Cand[] = []
  const segs = [
    ...r.channels.map((s) => ({ s, kind: 'kênh' as const })),
    ...(r.branches.length > 1 ? r.branches.map((s) => ({ s, kind: 'chi nhánh' as const })) : []),
  ].filter((x) => x.s.contribution != null)
  const segPct = (s: PeriodSegment) => (s.net.avg != null ? s.net.pctAvg : s.net.pctPrev)
  const segVs = (s: PeriodSegment) => (s.net.avg != null ? P.avgLabel : P.prevLabel)

  /* (2) Kênh / chi nhánh kéo giảm nhiều nhất */
  if (segs.length) {
    const w = segs.reduce((m, x) => (x.s.contribution! < m.s.contribution! ? x : m))
    const c = w.s.contribution!
    const explains = gap != null && gap < 0 ? c / gap : null
    if (c < 0 && ((explains != null && explains >= 0.3) || Math.abs(c) >= bigAbs)) {
      const lv: Level = w.s.net.level === 'unknown' || w.s.net.level === 'good' ? 'watch' : w.s.net.level
      const bits = [`${amt(w.s.net.value)}`, `${num(w.s.orders)} đơn`]
      if (explains != null) bits.push(`chiếm ${ap(Math.min(1, explains))} mức hụt`)
      cands.push({
        level: lv,
        title: clip(`${w.s.label} giảm ${amt(c)} so ${segVs(w.s)} (${sp(segPct(w.s))})`, 60),
        short: clip(bits.join(' · '), 90),
        detail: `${w.kind === 'kênh' ? 'Kênh' : 'Chi nhánh'} ${w.s.label}: ${amt(w.s.net.value)} trong kỳ, ${segVs(w.s)} ${amt(w.s.net.avg ?? w.s.net.prev ?? 0)}, ` +
          `chiếm ${ap(w.s.share)} ${RL === 'Doanh thu' ? 'doanh thu' : 'doanh thu bán lẻ'}.` + (explains != null ? ` Riêng ${w.kind} này chiếm ${ap(Math.min(1, explains))} mức hụt chung (${amt(gap!)}).` : ''),
        impact: Math.abs(c),
      })
    }
  }

  /* (3) Điểm sáng: kênh/chi nhánh tăng ≥ 20% hoặc món tăng hơn chuỗi ≥ 20% */
  const prodWin = P.mode === 'day' ? '7 ngày' : P.mode === 'week' ? 'tuần này' : 'tháng này'
  const prodBase = P.mode === 'day' ? 'TB 4 tuần' : P.prevLabel
  const chainF = 1 + (p.chainPct7 ?? 0)
  const excess = (x: ProductRow) => (x.baseRevenue7 == null ? 0 : x.revenue7 - x.baseRevenue7 * chainF)
  const lagNote = p.itemsLag ? ` Số liệu món đến ${ddmm(p.date)}.` : ''
  const chainNote = (x: ProductRow) => (p.chainPct7 != null && x.rel7 != null ? ` Cả chuỗi ${sp(p.chainPct7)}, nên so với chuỗi món này ${sp(x.rel7)}.` : '')
  const chainParen = p.chainPct7 != null ? ` (chuỗi ${sp(p.chainPct7)})` : ''
  const smallAbs = Math.min(500_000 * P.days, 3_000_000)
  const goods: Cand[] = []
  for (const { s, kind } of segs) {
    const sp0 = segPct(s)
    if (s.contribution! >= smallAbs && sp0 != null && sp0 >= 0.2) {
      goods.push({
        level: 'good',
        title: clip(`${s.label} tăng ${amt(s.contribution!)} so ${segVs(s)} (${sp(sp0)})`, 60),
        short: clip(`${amt(s.net.value)} · ${num(s.orders)} đơn · ${ap(s.share)} doanh thu`, 90),
        detail: `${kind === 'kênh' ? 'Kênh' : 'Chi nhánh'} ${s.label}: ${amt(s.net.value)} trong kỳ so với ${amt(s.net.avg ?? s.net.prev ?? 0)} (${segVs(s)}). Nên giữ nhịp ${kind} này.`,
        impact: s.contribution!,
      })
    }
  }
  const rise = p.rising.find((x) => x.rel7 != null && x.rel7 >= 0.2)
  if (rise && excess(rise) >= smallAbs) {
    goods.push({
      level: 'good',
      title: clip(`${shortName(rise.name)} ${sp(rise.pct7)}${chainParen}`, 60),
      short: clip(`${prodWin} ${amt(rise.revenue7)} · ${prodBase} ${amt(rise.baseRevenue7 ?? 0)} · ${num(rise.qty7)} phần`, 90),
      detail: `${rise.name}: ${prodWin} ${amt(rise.revenue7)} (${num(rise.qty7)} phần), ${prodBase} ${amt(rise.baseRevenue7 ?? 0)}.${chainNote(rise)}${lagNote}`,
      impact: excess(rise),
    })
  }
  if (goods.length) cands.push(goods.reduce((m, x) => (x.impact > m.impact ? x : m)))

  /* (4) Món giảm hơn chuỗi hoặc kết luận món mới */
  const p4: Cand[] = []
  const fall = p.falling[0]
  if (fall && excess(fall) <= -smallAbs) {
    p4.push({
      level: 'watch',
      title: clip(`${shortName(fall.name)} ${sp(fall.pct7)}${chainParen}`, 60),
      short: clip(fall.qty7 > 0
        ? `${prodWin} ${amt(fall.revenue7)} · ${prodBase} ${amt(fall.baseRevenue7 ?? 0)} · ${num(fall.qty7)} phần`
        : `${prodWin} chưa bán phần nào · ${prodBase} ${amt(fall.baseRevenue7 ?? 0)}`, 90),
      detail: `${fall.name}: ${prodWin} ${amt(fall.revenue7)} (${num(fall.qty7)} phần), ${prodBase} ${amt(fall.baseRevenue7 ?? 0)}.${chainNote(fall)}${lagNote}`,
      impact: Math.abs(excess(fall)),
    })
  }
  for (const l of launches as LaunchResult[]) {
    if (l.verdict !== 'weak' && l.verdict !== 'effective') continue
    const perDay = l.qtyPerDayLast7 != null ? `${num(l.qtyPerDayLast7)} phần/ngày` : null
    const bits = [`Ngày thứ ${l.days}`, perDay, l.revenueTotal > 0 ? `tổng ${amt(l.revenueTotal)}` : null].filter(Boolean)
    p4.push({
      level: l.verdict === 'weak' ? 'watch' : 'good',
      title: clip(`Món mới «${clip(l.launch.name, 30)}» ${l.verdict === 'weak' ? 'đang bán yếu' : 'đang hiệu quả'}`, 60),
      short: clip(bits.join(' · '), 90),
      detail: l.reasons.slice(0, 2).join(' '),
      impact: l.days > 0 ? (l.revenueTotal / l.days) * 7 : 0,
    })
  }
  if (p4.length) cands.push(p4.sort((a, b) => RANK[a.level] - RANK[b.level] || b.impact - a.impact)[0])

  /* (5) Khung giờ giảm mạnh */
  if (hours?.hasData) {
    const s = hours.slots
      .filter((x) => x.prev != null && x.pct != null && x.pct <= -0.15)
      .sort((a, b) => (a.pct as number) - (b.pct as number))[0]
    if (s) {
      const name = s.label.replace(/^khung\s+/i, '')
      cands.push({
        level: 'watch',
        title: clip(`Khung ${name.toLowerCase()} giảm ${ap(s.pct as number)}`, 60),
        short: clip(`${amt(s.cur)} so với ${amt(s.prev as number)} ${P.prevLabel}`, 90),
        detail: `Doanh thu khung ${name.toLowerCase()} ${amt(s.cur)} so với ${amt(s.prev as number)} ở ${P.prevLabel} (${sp(s.pct)}). Xem biểu đồ giờ bán để biết giờ nào hụt.`,
        impact: Math.abs((s.prev as number) - s.cur) * Math.max(1, hours.days),
      })
    }
  }

  cands.sort((a, b) => RANK[a.level] - RANK[b.level] || b.impact - a.impact)
  const out: Cand[] = []
  if (head && head.impact >= 0) out.push(head)
  out.push(...cands)
  if (head && head.impact < 0 && !out.length) out.push(head) // tổng ổn: chỉ hiện khi không có ý nào khác
  return out.slice(0, 4).map(({ level, title, short: s, detail }) => ({ level, title, short: s, detail }))
}
