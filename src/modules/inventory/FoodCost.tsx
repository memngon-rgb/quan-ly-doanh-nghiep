/**
 * Food cost % tổng (dùng cho Tổng quan tài chính và Tổng quan hàng hoá).
 * Giá vốn từ view v_item_food_cost: iPOS Inventory trước, tháng chưa có thì tạm dùng D01 (migration 0045).
 */
import { isDemo, sb } from '../../core/supabase'
import { vatPct, vatShare } from '../../core/vat'
import { listSales } from '../finance/api'

/** Một dòng của view v_daily_food_cost (ngày × chi nhánh × nguồn) */
interface CostDay {
  branch_id: string
  sale_date: string
  source: string
  revenue: number
  cost: number
  cost_pct: number | null
  revenue_no_cost: number
  cost_month: string | null
}

/** CostDay kèm doanh thu đã trừ VAT đầu ra */
export interface CostRow extends CostDay {
  revenue_ex: number
}

async function fetchAll<T>(table: string, cols: string, branchId: string, from: string, to: string): Promise<T[]> {
  if (isDemo) return []
  const out: T[] = []
  for (let page = 0; ; page++) {
    let q = sb().from(table).select(cols).gte('sale_date', from).lte('sale_date', to)
    if (branchId) q = q.eq('branch_id', branchId)
    const { data, error } = await q.order('sale_date').range(page * 1000, page * 1000 + 999)
    if (error) throw error
    out.push(...((data ?? []) as unknown as T[]))
    if ((data?.length ?? 0) < 1000) break
  }
  return out
}

/**
 * Tải food cost của khoảng ngày, đưa doanh thu về CHƯA VAT để cùng cơ sở với giá vốn
 * (giá vốn D01 của iPOS là giá nhập chưa VAT). Tỉ lệ VAT lấy theo từng chi nhánh từ
 * doanh thu A02 (cột Thuế VAT đầu ra) cùng khoảng ngày và cùng thuế suất
 * (8% đến hết 2026, 10% từ 2027); chưa có A02 thì tạm tính theo thuế suất của ngày đó.
 * vatEstimated: các mức đang tạm tính, vd '10%'; null = toàn bộ là số thật.
 */
export async function loadFoodCost(branchId: string, from: string, to: string): Promise<{ rows: CostRow[]; vatEstimated: string | null }> {
  const [days, sales] = await Promise.all([
    fetchAll<CostDay>('v_daily_food_cost', '*', branchId, from, to),
    listSales(branchId, from, to),
  ])
  const agg = new Map<string, { rev: number; vat: number }>()
  for (const s of sales) {
    const k = s.branch_id + '|' + vatPct(s.sale_date)
    const cur = agg.get(k) ?? { rev: 0, vat: 0 }
    cur.rev += Number(s.revenue); cur.vat += Number(s.vat ?? 0)
    agg.set(k, cur)
  }
  const est = new Set<number>()
  const share = (b: string, date: string): number => {
    const a = agg.get(b + '|' + vatPct(date))
    if (a && a.rev > 0 && a.vat > 0) return a.vat / a.rev
    est.add(vatPct(date))
    return vatShare(date)
  }
  const rows: CostRow[] = days.map((r) => ({ ...r, revenue_ex: Number(r.revenue) * (1 - share(r.branch_id, r.sale_date)) }))
  return { rows, vatEstimated: est.size ? [...est].sort((a, b) => a - b).map((x) => `${x}%`).join(' và ') : null }
}

export function foodCostTotals(rows: CostRow[]) {
  const revenue = rows.reduce((a, r) => a + Number(r.revenue), 0)
  const revenueEx = rows.reduce((a, r) => a + r.revenue_ex, 0)
  const cost = rows.reduce((a, r) => a + Number(r.cost), 0)
  const noCost = rows.reduce((a, r) => a + Number(r.revenue_no_cost), 0)
  const months = [...new Set(rows.map((r) => r.cost_month).filter(Boolean) as string[])].sort()
  return { revenue, revenueEx, cost, noCost, months, p: revenueEx ? cost / revenueEx : 0, pGross: revenue ? cost / revenue : 0 }
}

export const FOOD_COST_GOOD = 0.35
export const FOOD_COST_HIGH = 0.4
export const foodCostTone = (p: number) => (p <= FOOD_COST_GOOD ? 'var(--ok, #2e7d32)' : p > FOOD_COST_HIGH ? 'var(--danger, #c62828)' : 'var(--warn, #b26a00)')

/** Food cost % một tháng: đọc view gộp tháng (0045) cho nhanh; chưa có view thì dùng view theo ngày */
export async function loadMonthFoodPct(from: string, to: string): Promise<{ p: number; revenueEx: number; cost: number } | null> {
  if (isDemo) return null
  const rows: { branch_id: string; revenue: number; cost: number | null }[] = []
  for (let page = 0; ; page++) {
    const { data, error } = await sb().from('v_item_food_cost_month').select('branch_id,revenue,cost').eq('month', from).range(page * 1000, page * 1000 + 999)
    if (error) {
      if (!/schema cache|does not exist/i.test(error.message)) throw error
      const t = foodCostTotals((await loadFoodCost('', from, to)).rows)
      return { p: t.p, revenueEx: t.revenueEx, cost: t.cost }
    }
    rows.push(...((data ?? []) as typeof rows))
    if ((data?.length ?? 0) < 1000) break
  }
  const sales = await listSales('', from, to)
  const agg = new Map<string, { rev: number; vat: number }>()
  for (const s of sales) {
    const a = agg.get(s.branch_id) ?? { rev: 0, vat: 0 }
    a.rev += Number(s.revenue); a.vat += Number(s.vat ?? 0)
    agg.set(s.branch_id, a)
  }
  let revenueEx = 0, cost = 0
  for (const r of rows) {
    const a = agg.get(r.branch_id)
    const share = a && a.rev > 0 && a.vat > 0 ? a.vat / a.rev : vatShare(from)
    revenueEx += Number(r.revenue) * (1 - share); cost += Number(r.cost ?? 0)
  }
  return { p: revenueEx ? cost / revenueEx : 0, revenueEx, cost }
}
