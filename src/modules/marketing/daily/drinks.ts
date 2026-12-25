/**
 * Bán kèm nước: số ly nước trên 100 đơn bán lẻ, theo ngày / tuần / kênh.
 *
 * Giới hạn dữ liệu: D5 trên web có tổng từng hoá đơn nhưng không có món trong hoá đơn, còn số món (fin_item_sales)
 * là tổng theo ngày × kênh. Vì vậy đo được "ly nước / 100 đơn" chính xác, nhưng KHÔNG đo được "% hoá đơn có nước"
 * (một đơn mua 2 ly tính 2). Hai số gần bằng nhau khi phần lớn đơn chỉ mua 1 ly.
 *
 * Luôn tính bán lẻ (bỏ B2B/tiệc: một đơn tiệc 100 ly sẽ làm lệch tỉ lệ).
 */
import { addDays } from '../../../core/format'
import { channelGroup } from './report'
import { nameTokens } from './launchMatch'
import type { ChannelDay, ItemDay, Period } from './types'

/* ---------------------------------------------------------------- nhận diện nước */

const DRINK_WORDS = ['tra', 'ca phe', 'cafe', 'coffee', 'sua dau nanh', 'nuoc', 'nha dam', 'luu', 'matcha', 'soda', 'latte',
  'cacao', 'ca cao', 'sinh to', 'nuoc ep', 'tra sua', 'chanh day', 'tac', 'sam', 'atiso', 'mo']
const NOT_DRINK = ['phi', 'duong lai', 'nuoc duong', 'nuoc mam', 'nuoc tuong', 'nuoc sot', 'giao hang']

/** Có cụm từ (theo từ, không theo ký tự: "tra" không khớp "trang", "mo" không khớp "mo ") trong tên đã bỏ dấu. */
function hasPhrase(tokens: string[], phrase: string): boolean {
  const p = phrase.split(' ')
  for (let i = 0; i + p.length <= tokens.length; i++) if (p.every((w, j) => tokens[i + j] === w)) return true
  return false
}

/**
 * Số ly nước của MỘT phần món: 0 = không phải nước.
 * - Món có giá 0đ là tuỳ chọn (Ít đá, Nước đường lài, Sữa đậu chọn kèm…) → không tính, tránh đếm trùng với combo.
 * - Combo/set có "+ nước" / "1 nước" → 1 ly. Món nước thường → 1 ly.
 * - "mo" (mơ) chỉ tính khi đi với "nuoc" (Nước mơ); "tac", "sam" đứng riêng mới tính.
 */
export function drinkUnits(name: string, revenue: number): number {
  if (!(revenue > 0)) return 0
  const t = nameTokens(name)
  if (!t.length) return 0
  if (NOT_DRINK.some((w) => hasPhrase(t, w))) return 0
  if (t.includes('xoi') || t.includes('banh') || t.includes('tao') || t.includes('che') || t.includes('thach') || hasPhrase(t, 'sua chua')) {
    // món ăn: chỉ tính khi là combo có kèm nước
    return hasPhrase(t, 'nuoc') ? 1 : 0
  }
  for (const w of DRINK_WORDS) {
    if (w === 'mo' || w === 'tac' || w === 'sam') continue
    if (hasPhrase(t, w)) return 1
  }
  if (hasPhrase(t, 'tac') || hasPhrase(t, 'sam')) return 1
  return 0
}

/* ---------------------------------------------------------------- báo cáo */

export interface DrinkPoint { key: string; label: string; from: string; to: string; cups: number; orders: number; per100: number | null; aov: number | null; days: number }
export interface DrinkChannel { key: string; label: string; cups: number; orders: number; per100: number | null; prevPer100: number | null; delta: number | null }
export interface DrinkItem { code: string; name: string; cups: number; revenue: number; share: number }
export interface DrinkReport {
  hasData: boolean
  /** Kỳ đang xem (cắt đến ngày cuối có số món) */
  from: string; to: string; days: number
  cups: number; orders: number; per100: number | null
  revenue: number; revenueShare: number | null   // doanh thu nước / doanh thu món bán lẻ
  prevPer100: number | null; delta: number | null  // chênh lệch (ly/100 đơn) so với kỳ trước
  aov: number | null
  daily: DrinkPoint[]   // 28 ngày đến `to`
  weekly: DrinkPoint[]  // 12 tuần đến tuần chứa `to`
  /** 6 tháng đến tháng chứa `to` (tháng cuối tính đến `to`). change = chênh điểm so tháng trước;
   *  tháng chưa trọn so với cùng số ngày đầu tháng trước (vd 1–17/12 so 1–17/11) để công bằng. */
  monthly: (DrinkPoint & { change: number | null; cmpLabel: string })[]
  channels: DrinkChannel[]
  items: DrinkItem[]
}

const fin = (n: number) => (Number.isFinite(n) ? n : 0)
const ddmm = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}`
const dowMon = (s: string) => { const [y, m, d] = s.split('-').map(Number); return (new Date(y, m - 1, d).getDay() + 6) % 7 }

export function buildDrinkReport(items: ItemDay[], channels: ChannelDay[], P: Period): DrinkReport {
  const gc = new Map<string, ReturnType<typeof channelGroup>>()
  const grp = (raw: string) => { let g = gc.get(raw); if (!g) { g = channelGroup(raw ?? ''); gc.set(raw, g) } return g }
  const unitCache = new Map<string, number>()

  // Theo ngày (và ngày × kênh): ly, doanh thu món, doanh thu nước
  type Acc = { cups: number; itemRev: number; drinkRev: number }
  const byDay = new Map<string, Acc>()
  const byDayCh = new Map<string, Acc>()
  const itemDates = new Set<string>()
  for (const r of items) {
    const g = grp(r.source)
    if (g.isB2B) continue
    itemDates.add(r.sale_date)
    const k = `${r.item_code}|${r.item_name}|${fin(r.revenue) > 0 ? 1 : 0}`
    let u = unitCache.get(k)
    if (u === undefined) { u = drinkUnits(r.item_name ?? '', fin(r.revenue)); unitCache.set(k, u) }
    const a = byDay.get(r.sale_date) ?? { cups: 0, itemRev: 0, drinkRev: 0 }
    a.itemRev += fin(r.revenue)
    if (u > 0) { a.cups += u * fin(r.qty); a.drinkRev += fin(r.revenue) }
    byDay.set(r.sale_date, a)
    if (u > 0) {
      const kc = `${r.sale_date}|${g.key}`
      const c = byDayCh.get(kc) ?? { cups: 0, itemRev: 0, drinkRev: 0 }
      c.cups += u * fin(r.qty); byDayCh.set(kc, c)
    }
  }
  // Đơn bán lẻ theo ngày và ngày × kênh
  const ordDay = new Map<string, { orders: number; net: number }>()
  const ordDayCh = new Map<string, number>()
  const chLabel = new Map<string, string>()
  for (const c of channels) {
    const g = grp(c.channel)
    if (g.isB2B) continue
    const e = ordDay.get(c.sale_date) ?? { orders: 0, net: 0 }
    e.orders += fin(c.orders); e.net += fin(c.net); ordDay.set(c.sale_date, e)
    const kc = `${c.sale_date}|${g.key}`
    ordDayCh.set(kc, (ordDayCh.get(kc) ?? 0) + fin(c.orders)); chLabel.set(g.key, g.label)
  }
  // Ngày dùng được = có cả số món lẫn số đơn
  const ok = (d: string) => itemDates.has(d) && (ordDay.get(d)?.orders ?? 0) > 0

  const sum = (from: string, to: string): DrinkPoint => {
    let cups = 0, orders = 0, net = 0, days = 0
    for (let d = from; d <= to; d = addDays(d, 1)) {
      if (!ok(d)) continue
      days++; cups += byDay.get(d)?.cups ?? 0
      const o = ordDay.get(d)!; orders += o.orders; net += o.net
    }
    return { key: from, label: '', from, to, cups, orders, days, per100: orders > 0 ? (cups / orders) * 100 : null, aov: orders > 0 ? net / orders : null }
  }

  // Số món thường về trễ 1 ngày: cắt kỳ đến ngày cuối có số (lùi tối đa 3 ngày)
  let to = P.to
  for (let i = 0; i < 3 && !ok(to); i++) to = addDays(to, -1)
  if (!ok(to)) to = P.to
  const lag = Math.round((Date.parse(P.to) - Date.parse(to)) / 86_400_000)
  const from = to >= P.from ? P.from : addDays(P.from, -lag)
  const cur = sum(from, to)
  const prev = sum(addDays(P.prevFrom, -(to >= P.from ? 0 : lag)), addDays(P.prevTo, -lag))

  let revenue = 0, itemRev = 0
  for (let d = from; d <= to; d = addDays(d, 1)) if (ok(d)) { const a = byDay.get(d); if (a) { revenue += a.drinkRev; itemRev += a.itemRev } }

  const daily: DrinkPoint[] = []
  for (let i = 27; i >= 0; i--) {
    const d = addDays(to, -i)
    const p = sum(d, d)
    daily.push({ ...p, key: d, label: ddmm(d) })
  }
  const weekly: DrinkPoint[] = []
  const mon = addDays(to, -dowMon(to))
  for (let k = 11; k >= 0; k--) {
    const ws = addDays(mon, -7 * k)
    const we = k === 0 ? to : addDays(ws, 6)
    weekly.push({ ...sum(ws, we), key: ws, label: ddmm(ws) })
  }
  while (weekly.length && weekly[0].days === 0) weekly.shift()

  const monthly: DrinkReport['monthly'] = []
  const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`
  const lastDay = (y: number, m: number) => new Date(y, m, 0).getDate()
  const [ty, tm, td] = to.split('-').map(Number)
  for (let k = 5; k >= 0; k--) {
    const t = new Date(ty, tm - 1 - k, 1), y = t.getFullYear(), m = t.getMonth() + 1
    const ms = `${ym(y, m)}-01`
    const full = k > 0 || td === lastDay(y, m)
    const me = k === 0 ? to : `${ym(y, m)}-${String(lastDay(y, m)).padStart(2, '0')}`
    const p = sum(ms, me)
    const q = new Date(y, m - 2, 1), py = q.getFullYear(), pm = q.getMonth() + 1
    const pe = full ? lastDay(py, pm) : Math.min(td, lastDay(py, pm))
    const pp = sum(`${ym(py, pm)}-01`, `${ym(py, pm)}-${String(pe).padStart(2, '0')}`)
    const fair = pp.days >= 0.5 * Math.max(1, p.days)
    monthly.push({
      ...p, key: ms, label: `T${m}`,
      change: p.per100 != null && pp.per100 != null && fair ? p.per100 - pp.per100 : null,
      cmpLabel: full ? `T${pm}` : `1–${pe}/${pm}`,
    })
  }
  while (monthly.length && monthly[0].days === 0) monthly.shift()

  const chSum = (key: string, a: string, b: string) => {
    let cups = 0, orders = 0
    for (let d = a; d <= b; d = addDays(d, 1)) {
      if (!ok(d)) continue
      cups += byDayCh.get(`${d}|${key}`)?.cups ?? 0
      orders += ordDayCh.get(`${d}|${key}`) ?? 0
    }
    return { cups, orders, per100: orders > 0 ? (cups / orders) * 100 : null }
  }
  const out: DrinkChannel[] = []
  for (const [key, label] of chLabel) {
    const c = chSum(key, from, to)
    if (c.orders <= 0) continue
    const p = chSum(key, prev.from, prev.to)
    out.push({ key, label, cups: c.cups, orders: c.orders, per100: c.per100, prevPer100: p.per100, delta: c.per100 != null && p.per100 != null ? c.per100 - p.per100 : null })
  }
  out.sort((a, b) => b.orders - a.orders)

  // Món nước bán trong kỳ
  const im = new Map<string, DrinkItem & { nd: string }>()
  for (const r of items) {
    if (r.sale_date < from || r.sale_date > to || grp(r.source).isB2B || !ok(r.sale_date)) continue
    const u = unitCache.get(`${r.item_code}|${r.item_name}|${fin(r.revenue) > 0 ? 1 : 0}`) ?? 0
    if (u <= 0) continue
    const e = im.get(r.item_code) ?? { code: r.item_code, name: r.item_name ?? r.item_code, nd: '', cups: 0, revenue: 0, share: 0 }
    e.cups += u * fin(r.qty); e.revenue += fin(r.revenue)
    if (r.sale_date >= e.nd) { e.name = r.item_name ?? e.name; e.nd = r.sale_date }
    im.set(r.item_code, e)
  }
  const list = [...im.values()].sort((a, b) => b.cups - a.cups).map(({ nd: _nd, ...x }) => ({ ...x, share: cur.cups > 0 ? x.cups / cur.cups : 0 }))

  return {
    hasData: cur.days > 0 && cur.orders > 0,
    from, to, days: cur.days, cups: cur.cups, orders: cur.orders, per100: cur.per100,
    revenue, revenueShare: itemRev > 0 ? revenue / itemRev : null,
    prevPer100: prev.days >= 0.5 * Math.max(1, cur.days) ? prev.per100 : null,
    delta: cur.per100 != null && prev.per100 != null && prev.days >= 0.5 * Math.max(1, cur.days) ? cur.per100 - prev.per100 : null,
    aov: cur.aov, daily, weekly, monthly, channels: out, items: list,
  }
}
