/**
 * Lưu / đọc P&L: bảng pnl_docs (migration 0051). Chưa chạy migration hoặc đang ở bản demo
 * thì lưu tạm trong trình duyệt (localStorage) và báo rõ trên trang.
 */
import { isDemo, sb } from '../../../core/supabase'
import { addDays } from '../../../core/format'
import type { Branch } from '../../../core/types'
import { listCategories, listChannels, listSales, listTx } from '../api'
import { normText } from '../ipos'
import { listUtilityMonths } from '../../store/api'
import { channelOf, type Unit, type Values } from './template'
import { lineOfCategory, unitOfBranch, type Drivers, type Live } from './model'

export type DocKind = 'actual' | 'drivers'
export interface PnlDoc<T> { period: string; kind: DocKind; status: 'draft' | 'locked'; data: T; source: string; updated_at?: string }
export interface ActualData { values: Values; title: string; importedAt: string; checks?: number }

const LS = (kind: DocKind, period: string) => `mem-pnl:${kind}:${period}`
let tableMissing = false
export const pnlTableMissing = () => tableMissing || isDemo
const missing = (e: { code?: string } | null) => e?.code === '42P01' || e?.code === 'PGRST205'

export async function loadDoc<T>(kind: DocKind, period: string): Promise<PnlDoc<T> | null> {
  const local = (): PnlDoc<T> | null => { try { const s = localStorage.getItem(LS(kind, period)); return s ? JSON.parse(s) : null } catch { return null } }
  if (isDemo) return local()
  const { data, error } = await sb().from('pnl_docs').select('*').eq('period', period).eq('kind', kind).maybeSingle()
  if (missing(error)) { tableMissing = true; return local() }
  if (error) throw error
  return (data as PnlDoc<T> | null) ?? local()
}

/** Ghi bản P&L. Bản đã "locked" (tháng đã chốt) không ghi đè được — DB cũng chặn. */
export async function saveDoc<T>(doc: PnlDoc<T>): Promise<'db' | 'local'> {
  if (isDemo || tableMissing) { localStorage.setItem(LS(doc.kind, doc.period), JSON.stringify(doc)); return 'local' }
  const { data: cur, error: e1 } = await sb().from('pnl_docs').select('status').eq('period', doc.period).eq('kind', doc.kind).maybeSingle()
  if (missing(e1)) { tableMissing = true; localStorage.setItem(LS(doc.kind, doc.period), JSON.stringify(doc)); return 'local' }
  if (e1) throw e1
  if (cur?.status === 'locked') throw new Error('Bản này đã chốt, không ghi đè.')
  const row = { period: doc.period, kind: doc.kind, status: doc.status, data: doc.data, source: doc.source }
  const { error } = cur
    ? await sb().from('pnl_docs').update(row).eq('period', doc.period).eq('kind', doc.kind)
    : await sb().from('pnl_docs').insert(row)
  if (error) throw error
  localStorage.removeItem(LS(doc.kind, doc.period))
  return 'db'
}

/** Ngày đầu, cuối tháng 'YYYY-MM' */
export function monthDays(period: string): string[] {
  const out: string[] = []
  for (let d = `${period}-01`; d.startsWith(period); d = addDays(d, 1)) out.push(d)
  return out
}

/** Giá vốn NVL theo ngày = số món bán × giá vốn công thức Inventory (view v_item_food_cost, 0045) */
async function loadFood(from: string, to: string): Promise<{ rows: { branch_id: string; sale_date: string; cost: number | null }[]; missing: boolean }> {
  if (isDemo) return { rows: [], missing: true }
  // nhanh: DB cộng sẵn theo cửa hàng × ngày (0052); chưa chạy migration thì tải từng món như cũ
  const agg = await sb().rpc('pnl_food_daily', { p_from: from, p_to: to })
  if (!agg.error) return { rows: (agg.data ?? []) as { branch_id: string; sale_date: string; cost: number | null }[], missing: false }
  const rows: { branch_id: string; sale_date: string; cost: number | null }[] = []
  for (let page = 0; page < 50; page++) {
    const { data, error } = await sb().from('v_item_food_cost').select('branch_id,sale_date,cost').gte('sale_date', from).lte('sale_date', to).range(page * 1000, page * 1000 + 999)
    if (error) return { rows, missing: true }
    rows.push(...(data as typeof rows))
    if ((data?.length ?? 0) < 1000) break
  }
  return { rows, missing: false }
}

/** Giá vốn NVL theo cửa hàng × ngày (tải riêng vì lâu nhất; trang hiện số trước rồi cập nhật) */
export async function loadFoodByUnit(period: string, branches: Branch[]): Promise<{ food: Live['food']; missing: boolean }> {
  const days = monthDays(period)
  const unitOf = new Map(branches.map((b) => [b.id, unitOfBranch(b.name)]))
  const res = await loadFood(days[0], days[days.length - 1])
  const food: Live['food'] = {}
  for (const f of res.rows) {
    const u = unitOf.get(f.branch_id)
    if (!u || u === 'CTY' || f.cost == null) continue
    ;(food[u] ??= {})[f.sale_date] = (food[u]![f.sale_date] ?? 0) + Number(f.cost)
  }
  return { food, missing: res.missing }
}

/** Tải toàn bộ dữ liệu thực tế của tháng để dựng P&L theo ngày */
export async function loadLive(period: string, branches: Branch[], withFood = true): Promise<Live> {
  const days = monthDays(period)
  const from = days[0]
  const to = days[days.length - 1]
  const unitOf = new Map(branches.map((b) => [b.id, unitOfBranch(b.name)]))
  const [chans, sales, cats, tx, food, utils] = await Promise.all([
    listChannels('', from, to), listSales('', from, to), listCategories(), listTx('', from, to), withFood ? loadFood(from, to) : Promise.resolve({ rows: [], missing: false }),
    listUtilityMonths('').catch(() => []),
  ])
  const live: Live = { days, lastDay: {}, rev: {}, vat: {}, food: {}, ledger: {}, unmapped: [], utility: {}, foodMissing: food.missing }
  for (const c of chans) {
    const u = unitOf.get(c.branch_id)
    if (!u || u === 'CTY') continue
    const ch = channelOf(c.channel, normText)
    const t = (((live.rev[u] ??= {})[c.sale_date] ??= {})[ch] ??= { gross: 0, net: 0 })
    t.gross += Number(c.gross) || 0
    t.net += Number(c.net) || 0
    if (!live.lastDay[u] || c.sale_date > live.lastDay[u]!) live.lastDay[u] = c.sale_date
  }
  for (const s of sales) {
    const u = unitOf.get(s.branch_id)
    if (!u || u === 'CTY') continue
    ;(live.vat[u] ??= {})[s.sale_date] = ((live.vat[u]![s.sale_date] ?? 0) + (Number(s.vat) || 0))
  }
  for (const f of food.rows) {
    const u = unitOf.get(f.branch_id)
    if (!u || u === 'CTY' || f.cost == null) continue
    ;(live.food[u] ??= {})[f.sale_date] = (live.food[u]![f.sale_date] ?? 0) + Number(f.cost)
  }
  const catOf = new Map(cats.map((c) => [c.id, c]))
  const un = new Map<string, Live['unmapped'][number]>()
  for (const t of tx) {
    const u = unitOf.get(t.branch_id)
    const c = t.category_id ? catOf.get(t.category_id) : undefined
    if (!u || !c) continue
    const line = lineOfCategory(c)
    if (line === null) continue
    if (line === 'unmapped' || u === 'CTY') {
      if (t.type !== 'expense') continue
      const k = `${c.name}|${u}`
      const x = un.get(k) ?? { name: c.name, unit: u, amount: 0, count: 0 }
      x.amount += Number(t.amount); x.count++
      un.set(k, x)
      continue
    }
    const sign = t.type === 'income' ? (line === 'thu_khac' ? 1 : -1) : 1
    const m = ((live.ledger[line] ??= {})[u] ??= {})
    m[t.tx_date] = (m[t.tx_date] ?? 0) + sign * Number(t.amount)
  }
  live.unmapped = [...un.values()].sort((a, b) => b.amount - a.amount)
  // điện nước: hoá đơn tháng này, chưa có thì tháng gần nhất
  for (const m of utils) {
    const u = unitOf.get(m.branch_id)
    if (!u || u === 'CTY' || m.month.slice(0, 7) > period) continue
    const cur = live.utility[u as Unit]
    if (cur && cur.month >= m.month) continue
    const e = Number(m.electric_cost) || 0, w = Number(m.water_cost) || 0
    if (e || w) live.utility[u as Unit] = { month: m.month, electric: e, water: w }
  }
  return live
}

export type { Drivers }
