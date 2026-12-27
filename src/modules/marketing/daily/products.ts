import { addDays, num, pct, short, vnDate } from '../../../core/format'
import { channelGroup } from './report'
import type {
  BuildProductReport, ChannelDay, EvaluateLaunch, ItemDay, LaunchPoint, LaunchResult, ProductClass, ProductReport, ProductRow,
} from './types'

/* Số ngày tối đa được lùi khi dữ liệu món của ngày D chưa về */
const MAX_ITEM_LAG = 3

const fin = (n: number) => (Number.isFinite(n) ? n : 0)
const div = (a: number, b: number): number | null => (b > 0 ? a / b : null)
const dec1 = (v: number) => v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })

/** Dòng món bán lẻ (bỏ B2B / tiệc). */
function retailItems(items: ItemDay[]): ItemDay[] {
  const cache = new Map<string, boolean>()
  return items.filter((r) => {
    let b2b = cache.get(r.source)
    if (b2b === undefined) { b2b = channelGroup(r.source ?? '').isB2B; cache.set(r.source, b2b) }
    return !b2b
  })
}

function retailChannels(channels: ChannelDay[]): ChannelDay[] {
  const cache = new Map<string, boolean>()
  return channels.filter((r) => {
    let b2b = cache.get(r.channel)
    if (b2b === undefined) { b2b = channelGroup(r.channel ?? '').isB2B; cache.set(r.channel, b2b) }
    return !b2b
  })
}

/** Ngày món thực sự dùng: D nếu có dòng món, nếu không lùi tối đa 3 ngày. */
function resolveItemDate(items: ItemDay[], date: string): { date: string; lag: boolean } {
  const dates = new Set(items.map((r) => r.sale_date))
  for (let i = 0; i <= MAX_ITEM_LAG; i++) {
    const d = addDays(date, -i)
    if (dates.has(d)) return { date: d, lag: i > 0 }
  }
  return { date, lag: false }
}

/** Đơn và doanh thu thuần bán lẻ theo ngày (từ kênh). */
function retailByDay(channels: ChannelDay[]): Map<string, { orders: number; net: number }> {
  const m = new Map<string, { orders: number; net: number }>()
  for (const c of retailChannels(channels)) {
    const e = m.get(c.sale_date) ?? { orders: 0, net: 0 }
    e.orders += fin(c.orders); e.net += fin(c.net)
    m.set(c.sale_date, e)
  }
  return m
}

/** Doanh thu bán lẻ theo mã món trong khoảng [from, to]. */
function revenueByCode(rows: ItemDay[], from: string, to: string): Map<string, number> {
  const m = new Map<string, number>()
  for (const r of rows) {
    if (r.sale_date < from || r.sale_date > to) continue
    m.set(r.item_code, (m.get(r.item_code) ?? 0) + fin(r.revenue))
  }
  return m
}

/* ============================================================ buildProductReport */

interface Acc {
  code: string; name: string; nameDate: string; firstSeen: string
  qtyDay: number; revenueDay: number; qty7: number; revenue7: number; baseQty: number; baseRev: number
  mix: Map<string, { label: string; rev: number }>
}

/** Bỏ chi nhánh đã đóng (không có số kênh trong 7 ngày đến D) để không kéo lệch nền so sánh. */
function openBranchItems(data: { channels: { branch_id: string; sale_date: string }[]; items: ItemDay[] }, D: string): ItemDay[] {
  const from7 = addDays(D, -7)
  const active = new Set<string>()
  for (const r of data.channels) if (r.sale_date >= from7 && r.sale_date <= D) active.add(r.branch_id)
  return active.size ? data.items.filter((r) => active.has(r.branch_id)) : data.items
}

export const buildProductReport: BuildProductReport = (data, date) => {
  const retail = retailItems(openBranchItems(data, date))
  const { date: D, lag } = resolveItemDate(retail, date)
  const from7 = addDays(D, -6)
  const baseFrom = addDays(D, -34), baseTo = addDays(D, -7)
  const tooNewAfter = addDays(D, -20)

  let earliest = ''
  const acc = new Map<string, Acc>()
  for (const r of retail) {
    if (r.sale_date > D) continue
    if (!earliest || r.sale_date < earliest) earliest = r.sale_date
    let a = acc.get(r.item_code)
    if (!a) {
      a = { code: r.item_code, name: r.item_name ?? r.item_code, nameDate: '', firstSeen: r.sale_date,
        qtyDay: 0, revenueDay: 0, qty7: 0, revenue7: 0, baseQty: 0, baseRev: 0, mix: new Map() }
      acc.set(r.item_code, a)
    }
    if (r.sale_date < a.firstSeen) a.firstSeen = r.sale_date
    if (r.item_name && r.sale_date >= a.nameDate) { a.name = r.item_name; a.nameDate = r.sale_date }
    const q = fin(r.qty), v = fin(r.revenue)
    if (r.sale_date === D) { a.qtyDay += q; a.revenueDay += v }
    if (r.sale_date >= from7) {
      a.qty7 += q; a.revenue7 += v
      const g = channelGroup(r.source ?? '')
      const e = a.mix.get(g.key) ?? { label: g.label, rev: 0 }
      e.rev += v; a.mix.set(g.key, e)
    } else if (r.sale_date >= baseFrom && r.sale_date <= baseTo) {
      a.baseQty += q; a.baseRev += v
    }
  }

  const list = [...acc.values()].filter((a) => a.revenue7 !== 0 || a.baseRev !== 0)
  const total7 = list.reduce((s, a) => s + Math.max(0, a.revenue7), 0)
  list.sort((x, y) => y.revenue7 - x.revenue7 || x.code.localeCompare(y.code))

  // Xu hướng chung của chuỗi (chỉ các món đủ lịch sử để so): tăng/giảm của từng món được đo so với mốc này
  let curWithBase = 0, baseWithBase = 0
  for (const a of list) if (a.firstSeen <= tooNewAfter) { curWithBase += a.revenue7; baseWithBase += a.baseRev / 4 }
  const chainPct7 = baseWithBase > 0 ? curWithBase / baseWithBase - 1 : null
  const chainF = 1 + (chainPct7 ?? 0)

  const newSince = addDays(D, -27)
  const datasetNewAfter = earliest ? addDays(earliest, 7) : ''
  const oldBy = addDays(D, -28)
  let cum = 0
  const rows: ProductRow[] = list.map((a) => {
    const hasBase = a.firstSeen <= tooNewAfter
    const baseQty7 = hasBase ? a.baseQty / 4 : null
    const baseRevenue7 = hasBase ? a.baseRev / 4 : null
    const pct7 = baseRevenue7 != null && baseRevenue7 > 0 ? (a.revenue7 - baseRevenue7) / baseRevenue7 : null
    const contribution7 = baseRevenue7 != null ? a.revenue7 - baseRevenue7 : null
    const rel7 = pct7 != null && chainF > 0 ? (1 + pct7) / chainF - 1 : null
    const share7 = total7 > 0 ? Math.max(0, a.revenue7) / total7 : 0
    const before = cum
    cum += share7
    const mixTotal = [...a.mix.values()].reduce((s, e) => s + Math.max(0, e.rev), 0)
    const channelMix = [...a.mix.entries()]
      .map(([key, e]) => ({ key, label: e.label, share: mixTotal > 0 ? Math.max(0, e.rev) / mixTotal : 0 }))
      .filter((e) => e.share > 0)
      .sort((x, y) => y.share - x.share)

    let cls: ProductClass = 'normal'
    const soldSomething = a.qty7 > 0 || a.baseQty > 0
    if (a.firstSeen >= newSince && a.firstSeen > datasetNewAfter) cls = 'new'
    else if (before < 0.8 && (rel7 == null || rel7 > -0.2)) cls = 'core'
    else if (rel7 != null && rel7 >= 0.2 && total7 > 0 && a.revenue7 >= 0.01 * total7) cls = 'rising'
    else if (rel7 != null && rel7 <= -0.2 && total7 > 0 && (baseRevenue7 ?? 0) >= 0.01 * total7) cls = 'falling'
    else if (before >= 0.95 && a.qty7 < 7 && a.firstSeen <= oldBy && soldSomething) cls = 'weak'

    return {
      code: a.code, name: a.name,
      qtyDay: a.qtyDay, revenueDay: a.revenueDay, qty7: a.qty7, revenue7: a.revenue7,
      baseQty7, baseRevenue7, pct7, rel7, contribution7, share7, cumShare: Math.min(1, cum),
      firstSeen: a.firstSeen, channelMix, cls,
    }
  })

  // Xếp theo phần chênh so với mức "đi theo xu hướng chuỗi"
  const c7 = (r: ProductRow) => (r.baseRevenue7 == null ? 0 : r.revenue7 - r.baseRevenue7 * chainF)
  return withoutStopped({
    date: D,
    itemsLag: lag,
    chainPct7,
    rows,
    top: rows.slice(0, 10),
    rising: rows.filter((r) => r.cls === 'rising').sort((x, y) => c7(y) - c7(x)).slice(0, 8),
    falling: rows
      .filter((r) => r.cls === 'falling' || (r.cls === 'core' && r.rel7 != null && r.rel7 <= -0.2))
      .sort((x, y) => c7(x) - c7(y)).slice(0, 8),
    weak: rows.filter((r) => r.cls === 'weak').sort((x, y) => x.revenue7 - y.revenue7).slice(0, 10),
    fresh: rows.filter((r) => r.cls === 'new').sort((x, y) => y.revenue7 - x.revenue7),
    stopped: [],
  }, retail, D)
}


/** Món bán đều (≥ 40% số ngày trong 28 ngày trước lần bán cuối): STOP_DAYS ngày không bán thì coi là ngưng. */
export const STOP_DAYS = 5
/** Món bán thưa (đồ đóng gói, bán vài ngày một lần): cần lâu hơn mới coi là ngưng. */
export const STOP_DAYS_SPARSE = 14

/**
 * Bỏ món đã ngưng bán khỏi các danh sách. Xu hướng chuỗi (đã tính trước) giữ nguyên; danh sách bị ẩn ở `stopped`.
 */
export function withoutStopped(p: ProductReport, retail: ItemDay[], D: string): ProductReport {
  const days = new Map<string, Set<string>>()
  for (const r of retail) {
    if (r.sale_date > D || fin(r.qty) <= 0) continue
    let set = days.get(r.item_code)
    if (!set) days.set(r.item_code, (set = new Set()))
    set.add(r.sale_date)
  }
  const info = (code: string) => {
    const set = days.get(code)
    if (!set?.size) return { stopped: true, last: null as string | null }
    let last = ''
    for (const d of set) if (d > last) last = d
    const from28 = addDays(last, -27)
    let n = 0
    for (const d of set) if (d >= from28) n++
    const need = n / 28 >= 0.4 ? STOP_DAYS : STOP_DAYS_SPARSE
    return { stopped: last < addDays(D, -(need - 1)), last }
  }
  const stoppedRows: { code: string; name: string; lastSeen: string | null }[] = []
  for (const r of p.rows) { const i = info(r.code); if (i.stopped) stoppedRows.push({ code: r.code, name: r.name, lastSeen: i.last }) }
  if (!stoppedRows.length) return { ...p, stopped: [] }
  const gone = new Set(stoppedRows.map((r) => r.code))
  const keep = (xs: ProductRow[]) => xs.filter((r) => !gone.has(r.code))
  const rows = keep(p.rows)
  return { ...p, rows, top: rows.slice(0, 10), rising: keep(p.rising), falling: keep(p.falling), weak: keep(p.weak), fresh: keep(p.fresh), stopped: stoppedRows }
}

/* ================================================================ evaluateLaunch */

export const evaluateLaunch: EvaluateLaunch = (data, launch, date) => {
  const retail = retailItems(data.items)
  const { date: D } = resolveItemDate(retail, date)
  const codes = new Set(launch.item_codes)
  // Chưa ghi ngày ra mắt → ngày bán đầu tiên của các mã trong dữ liệu
  let L = launch.launch_date ?? ''
  if (!L) for (const r of retail) if (codes.has(r.item_code) && (!L || r.sale_date < L)) L = r.sale_date
  const tQty = launch.target_qty_per_day != null && launch.target_qty_per_day > 0 ? launch.target_qty_per_day : null
  const tRev = launch.target_revenue_per_day != null && launch.target_revenue_per_day > 0 ? launch.target_revenue_per_day : null
  const byDay = retailByDay(data.channels)

  // Chuỗi theo ngày
  const qtyByDay = new Map<string, { qty: number; revenue: number }>()
  for (const r of retail) {
    if (!codes.has(r.item_code) || r.sale_date < L || r.sale_date > D) continue
    const e = qtyByDay.get(r.sale_date) ?? { qty: 0, revenue: 0 }
    e.qty += fin(r.qty); e.revenue += fin(r.revenue)
    qtyByDay.set(r.sale_date, e)
  }
  const series: LaunchPoint[] = []
  // Ngày có doanh thu nhưng chưa có số món = CHƯA CÓ SỐ, không phải bán 0 phần: bỏ khỏi chuỗi và nói rõ
  const itemDays = new Set(data.items.map((r) => r.sale_date))
  const channelDays = new Set(data.channels.map((r) => r.sale_date))
  const noData: string[] = []
  if (L) for (let d = L; d <= date; d = addDays(d, 1)) if (channelDays.has(d) && !itemDays.has(d)) noData.push(d)
  if (L) for (let d = L; d <= D; d = addDays(d, 1)) {
    if (noData.includes(d)) continue
    const e = qtyByDay.get(d) ?? { qty: 0, revenue: 0 }
    const orders = byDay.get(d)?.orders
    const hit = (tQty == null && tRev == null) || orders == null ? null : (tQty == null || e.qty >= tQty) && (tRev == null || e.revenue >= tRev)
    series.push({ date: d, qty: e.qty, revenue: e.revenue, attach: orders != null && orders > 0 ? e.qty / orders : null, hit })
  }
  const days = series.length
  const qtyTotal = series.reduce((s, p) => s + p.qty, 0)
  const revenueTotal = series.reduce((s, p) => s + p.revenue, 0)

  const windowStats = (pts: LaunchPoint[]) => {
    let qty = 0, rev = 0, nDays = 0, aQty = 0, aOrders = 0, hits = 0
    for (const p of pts) {
      const o = byDay.get(p.date)
      if (!o) continue
      nDays++; qty += p.qty; rev += p.revenue
      if (p.hit) hits++
      if (o.orders > 0) { aQty += p.qty; aOrders += o.orders }
    }
    return { perDay: nDays > 0 ? qty / nDays : null, revPerDay: nDays > 0 ? rev / nDays : null, attach: div(aQty, aOrders), nDays, hits }
  }
  const first = windowStats(series.slice(0, 7))
  const last = windowStats(series.slice(-7))

  // Tỉ trọng và hạng trong 7 ngày gần nhất so với mọi món bán lẻ
  let shareLast7: number | null = null, rankLast7: number | null = null
  if (days > 0) {
    const from = addDays(D, -6)
    const rev = revenueByCode(retail, from, D)
    // Món mới chỉ tính phần bán từ ngày ra mắt (trường hợp mã đã bán thử trước đó)
    const mine = series.filter((p) => p.date >= from).reduce((s, p) => s + p.revenue, 0)
    let total = 0
    const others: number[] = []
    for (const [code, v] of rev) {
      total += Math.max(0, v)
      if (!codes.has(code)) others.push(v)
    }
    shareLast7 = total > 0 ? Math.max(0, mine) / total : null
    rankLast7 = mine > 0 ? 1 + others.filter((v) => v > mine).length : null
  }

  const target = tQty
  const vsTarget = tQty != null && last.perDay != null ? last.perDay / tQty : null
  const vsTargetRevenue = tRev != null && last.revPerDay != null ? last.revPerDay / tRev : null
  const parts = [vsTarget, vsTargetRevenue].filter((x): x is number => x != null)
  const vsTargetAll = parts.length ? Math.min(...parts) : null
  const hasTarget = tQty != null || tRev != null

  const meanNet = (from: string, to: string) => {
    let s = 0, n = 0
    for (let d = from; d <= to; d = addDays(d, 1)) { const e = byDay.get(d); if (e) { s += e.net; n++ } }
    return n > 0 ? s / n : null
  }
  const retailBefore = L ? meanNet(addDays(L, -28), addDays(L, -1)) : null
  const retailAfter = L && L <= date ? meanNet(L, date) : null

  // Kết luận
  const a1 = first.attach, aL = last.attach
  const attachKept = a1 == null || aL == null || aL >= 0.85 * a1
  const attachDropped = a1 != null && aL != null && aL < 0.6 * a1
  // Có mục tiêu: kết luận theo TB 7 ngày gần nhất so với mục tiêu (từng ngày chỉ để xem nhịp, vì T7/CN bán khác ngày thường)
  //   ≥ 100% → Hiệu quả · 80–100% → Theo dõi (gần đạt) · < 80% → Chưa hiệu quả
  // Chưa đặt mục tiêu: theo hạng doanh thu 7 ngày (top 15) và tỉ lệ kèm đơn giữ được
  let verdict: LaunchResult['verdict']
  if (days < 7) verdict = 'too_early'
  else if (qtyTotal <= 0) verdict = 'weak'
  else if (hasTarget) verdict = vsTargetAll == null ? 'watch' : vsTargetAll >= 1 ? 'effective' : vsTargetAll >= 0.8 ? 'watch' : 'weak'
  else if (rankLast7 != null && rankLast7 <= 15 && attachKept) verdict = 'effective'
  else if (attachDropped) verdict = 'weak'
  else verdict = 'watch'

  const reasons: string[] = []
  if (days <= 0) {
    reasons.push(`Chưa đến ngày ra mắt hoặc chưa có dữ liệu món từ ${L}.`)
  } else if (qtyTotal <= 0) {
    reasons.push(`Chưa ghi nhận phần nào bán lẻ sau ${days} ngày ra mắt: kiểm tra lại mã món trên iPOS hoặc món chưa lên menu.`)
  } else {
    if (verdict === 'too_early') reasons.push(`Mới ra mắt ${days} ngày, cần đủ 7 ngày để đánh giá: đã bán ${num(qtyTotal)} phần, ${short(revenueTotal)}.`)
    if (last.perDay != null) {
      const head = days > 7 ? '7 ngày gần nhất bán' : 'Đang bán'
      if (hasTarget) {
        const bits: string[] = []
        if (target != null && vsTarget != null) bits.push(`${dec1(last.perDay)}/${num(target)} phần/ngày (${pct(Math.round(vsTarget * 100) / 100)})`)
        if (tRev != null && vsTargetRevenue != null && last.revPerDay != null) bits.push(`${short(last.revPerDay)}/${short(tRev)} doanh thu/ngày (${pct(Math.round(vsTargetRevenue * 100) / 100)})`)
        reasons.push(`${head} ${bits.join(', ')}${last.nDays > 0 ? `; đạt mục tiêu ${last.hits}/${last.nDays} ngày` : ''}.`)
      } else {
        reasons.push(`${head} ${dec1(last.perDay)} phần/ngày${rankLast7 != null ? `, xếp hạng ${rankLast7} theo doanh thu 7 ngày` : ''}${shareLast7 != null ? ` (${pct(shareLast7)} doanh thu món)` : ''}. Chưa đặt mục tiêu nên đánh giá theo hạng.`)
      }
    }
    if (days > 7 && a1 != null && aL != null) {
      if (attachDropped) reasons.push(`Tỉ lệ kèm đơn giảm từ ${pct(a1)} xuống ${pct(aL)}: khách thử rồi không quay lại.`)
      else if (aL >= 0.85 * a1) reasons.push(`Tỉ lệ kèm đơn giữ vững: ${pct(a1)} tuần đầu → ${pct(aL)} 7 ngày gần nhất.`)
      else reasons.push(`Tỉ lệ kèm đơn giảm nhẹ từ ${pct(a1)} xuống ${pct(aL)}, cần theo dõi thêm.`)
    } else if (aL != null) {
      reasons.push(`Tỉ lệ kèm đơn hiện tại ${pct(aL)} (cứ 100 đơn bán lẻ có ${dec1(aL * 100)} phần).`)
    }
    if (retailBefore != null && retailAfter != null)
      reasons.push(`Doanh thu bán lẻ/ngày trước và sau ra mắt: ${short(retailBefore)} → ${short(retailAfter)} (chỉ tham khảo).`)
  }
  if (noData.length) reasons.unshift(`Thiếu số món ${noData.length} ngày (${noData.map((d) => vnDate(d).slice(0, 5)).join(', ')}): chưa tính các ngày này.`)
  else if (date !== D && days > 0) reasons.push(`Dữ liệu món mới có đến ${vnDate(D).slice(0, 5)}.`)

  return {
    launch, days, series,
    qtyPerDayFirst7: first.perDay, qtyPerDayLast7: last.perDay,
    revenueTotal, qtyTotal,
    attachFirst7: a1, attachLast7: aL,
    shareLast7, rankLast7, vsTarget,
    revenuePerDayLast7: last.revPerDay, vsTargetRevenue, vsTargetAll,
    hitDays7: hasTarget ? last.hits : null, days7: last.nDays,
    retailBefore, retailAfter,
    verdict, reasons: reasons.slice(0, 4),
  }
}

