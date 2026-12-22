/**
 * Tính tác động của deal theo kênh và của món mới. Thuần tính toán, không gọi API.
 * Mốc so sánh của ngày d = TB tối đa 4 ngày CÙNG THỨ gần nhất, trước d và trước ngày bắt đầu sự kiện
 * (không lấy ngày đang chạy deal làm mốc). Chỉ tính chi nhánh còn bán từ khi sự kiện bắt đầu. Luôn bỏ B2B.
 */
import { addDays } from '../../../core/format'
import { channelGroup } from '../daily/report'
import type { ChannelDay, ItemDay, Launch } from '../daily/types'

export interface CampaignDay extends ChannelDay { discount: number; commission: number }
export interface Campaign { id: string; name: string; channel: string; start_date: string; end_date: string; item_codes: string[]; note: string }

export interface Sum { net: number; orders: number; gross: number; discount: number; commission: number }
export interface Point { date: string; active: boolean; now: Sum | null; base: Sum | null; qty: number | null }
/** Tổng trên những ngày có CẢ số thật và mốc. */
export interface Total { days: number; now: Sum; base: Sum }

const zero = (): Sum => ({ net: 0, orders: 0, gross: 0, discount: 0, commission: 0 })
const KEYS = ['net', 'orders', 'gross', 'discount', 'commission'] as const
function add(a: Sum, b: Sum, k = 1) { for (const f of KEYS) a[f] += (Number(b[f]) || 0) * k }

export const lift = (now: number, base: number): number | null => (base > 0 ? (now - base) / base : null)

type Pick = (key: string) => boolean

/** ngày → tổng các kênh được chọn; ngày có số nhưng kênh không có đơn = 0, ngày không có số = không có khoá. */
function byDay(rows: CampaignDay[], pick: Pick, branches: Set<string>): Map<string, Sum> {
  const m = new Map<string, Sum>()
  for (const r of rows) {
    if (!branches.has(r.branch_id)) continue
    let s = m.get(r.sale_date)
    if (!s) { s = zero(); m.set(r.sale_date, s) }
    const g = channelGroup(r.channel)
    if (!g.isB2B && pick(g.key)) add(s, r)
  }
  return m
}

function baseline(days: Map<string, Sum>, date: string, start: string): Sum | null {
  const out = zero()
  let n = 0
  for (let k = 1; k <= 8 && n < 4; k++) {
    const d = addDays(date, -7 * k)
    const s = d < start ? days.get(d) : undefined
    if (s) { add(out, s); n++ }
  }
  if (!n) return null
  for (const f of KEYS) out[f] /= n
  return out
}

function total(points: Point[]): Total {
  const t: Total = { days: 0, now: zero(), base: zero() }
  for (const p of points) if (p.now && p.base) { t.days++; add(t.now, p.now); add(t.base, p.base) }
  return t
}

/** Chi nhánh có số từ ngày bắt đầu sự kiện. */
export function liveBranches(rows: ChannelDay[], start: string): Set<string> {
  return new Set(rows.filter((r) => r.sale_date >= start).map((r) => r.branch_id))
}

export const latestOf = (rows: { sale_date: string }[]) => rows.reduce<string | null>((m, r) => (!m || r.sale_date > m ? r.sale_date : m), null)

function points(rows: CampaignDay[], pick: Pick, br: Set<string>, start: string, from: string, to: string, end: string, qty: (d: string) => number | null): Point[] {
  const days = byDay(rows, pick, br)
  const out: Point[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) {
    out.push({ date: d, active: d >= start && d <= end, now: days.get(d) ?? null, base: baseline(days, d, start), qty: qty(d) })
  }
  return out
}

/** Số phần/ngày của các mã món; ngày chưa có số món = null (khác với bán 0 phần). */
function itemDays(items: ItemDay[], codes: string[], br: Set<string>, pick: Pick) {
  const seen = new Set<string>(), m = new Map<string, { qty: number; revenue: number }>()
  for (const r of items) {
    if (!br.has(r.branch_id)) continue
    seen.add(r.sale_date)
    const g = channelGroup(r.source ?? '')
    if (!codes.includes(r.item_code) || g.isB2B || !pick(g.key)) continue
    const e = m.get(r.sale_date) ?? { qty: 0, revenue: 0 }
    e.qty += Number(r.qty) || 0; e.revenue += Number(r.revenue) || 0
    m.set(r.sale_date, e)
  }
  return (d: string) => (codes.length && seen.has(d) ? m.get(d) ?? { qty: 0, revenue: 0 } : null)
}

export interface DealReport { points: Point[]; total: Total; others: Total; daysAll: number }

export function buildDeal(rows: CampaignDay[], items: ItemDay[], c: Campaign): DealReport {
  const br = liveBranches(rows, c.start_date)
  const on: Pick = (k) => k === c.channel
  const it = itemDays(items, c.item_codes, br, on)
  const from = addDays(c.start_date, -7)
  const p = points(rows, on, br, c.start_date, from, c.end_date, c.end_date, (d) => it(d)?.qty ?? null)
  const o = points(rows, (k) => !on(k), br, c.start_date, c.start_date, c.end_date, c.end_date, () => null)
  let daysAll = 0
  for (let d = c.start_date; d <= c.end_date; d = addDays(d, 1)) daysAll++
  return { points: p, total: total(p.filter((x) => x.active)), others: total(o), daysAll }
}

export interface LaunchRow { key: string; label: string; before: Total; after: Total }
export interface LaunchImpact {
  points: Point[]              // các kênh KHÔNG chạy deal
  rows: LaunchRow[]            // dòng đầu = các kênh không chạy deal
  itemQty: number | null; itemRevenue: number | null; itemDays: number
  verdict: 'early' | 'up' | 'flat' | 'down'
  /** Mức tăng đơn sau ra mắt trừ mức tăng đơn 7 ngày trước ra mắt (0,1 = 10 điểm %) */
  diffOrders: number | null; diffNet: number | null
}

/** dealKeys = các kênh có deal trùng thời gian: tách riêng để không tính công của deal cho món mới. */
export function buildLaunch(rows: CampaignDay[], items: ItemDay[], l: Launch, dealKeys: string[]): LaunchImpact {
  const start = l.launch_date!
  const br = liveBranches(rows, start)
  const clean: Pick = (k) => !dealKeys.includes(k)
  const it = itemDays(items, l.item_codes, br, () => true)
  const from = addDays(start, -7), to = addDays(start, 13)
  const mk = (pick: Pick) => points(rows, pick, br, start, from, to, to, (d) => (d >= start ? it(d)?.qty ?? null : null))
  const row = (key: string, label: string, p: Point[]): LaunchRow => ({ key, label, before: total(p.filter((x) => !x.active)), after: total(p.filter((x) => x.active)) })
  const main = mk(clean)
  const labels = new Map<string, string>()
  for (const r of rows) if (r.sale_date >= from && br.has(r.branch_id)) { const g = channelGroup(r.channel); if (!g.isB2B) labels.set(g.key, g.label) }
  const chans = [...labels].map(([k, lb]) => row(k, dealKeys.includes(k) ? `${lb} (đang có deal)` : lb, mk((x) => x === k))).sort((a, b) => b.after.now.net - a.after.now.net)
  const head = row('clean', dealKeys.length ? 'Các kênh không chạy deal' : 'Tất cả kênh bán lẻ', main)
  let qty = 0, revenue = 0, n = 0
  for (const p of main) { const e = p.active ? it(p.date) : null; if (e) { qty += e.qty; revenue += e.revenue; n++ } }
  const diff = (f: 'orders' | 'net') => {
    const a = lift(head.after.now[f], head.after.base[f]), b = lift(head.before.now[f], head.before.base[f])
    return a == null || b == null ? null : a - b
  }
  const diffOrders = diff('orders')
  const verdict = head.after.days < 7 || diffOrders == null ? 'early' : diffOrders >= 0.1 ? 'up' : diffOrders <= -0.1 ? 'down' : 'flat'
  return { points: main, rows: [head, ...chans], itemQty: n ? qty : null, itemRevenue: n ? revenue : null, itemDays: n, verdict, diffOrders, diffNet: diff('net') }
}
