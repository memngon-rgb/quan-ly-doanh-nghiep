import { useMemo, useState } from 'react'
import { useAuth } from '../../core/auth'
import { DateRangePicker, useDateRange } from '../../core/DateRange'
import { exportXlsx } from '../../core/excel'
import { money, monthLabel, num, pct, vnDate } from '../../core/format'
import { IconDownload } from '../../core/icons'
import { isDemo, sb } from '../../core/supabase'
import { Empty, ErrorBox, Loading, PageHead, useAsync } from '../../core/ui'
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

/** Một dòng của view v_item_food_cost (từng món) */
interface CostItem {
  branch_id: string
  source: string
  item_code: string
  item_name: string | null
  qty: number
  revenue: number
  unit_cost: number | null
  cost: number | null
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

/** VAT 8% tính trên giá đã gồm VAT, dùng khi chi nhánh chưa nhập báo cáo A02 */
const DEFAULT_VAT_SHARE = 0.08 / 1.08

/**
 * Tải food cost của khoảng ngày, đưa doanh thu về CHƯA VAT để cùng cơ sở với giá vốn
 * (giá vốn D01 của iPOS là giá nhập chưa VAT). Tỉ lệ VAT lấy theo từng chi nhánh từ
 * doanh thu A02 (cột Thuế VAT đầu ra) cùng khoảng ngày; chưa có A02 thì tạm tính 8%.
 */
export async function loadFoodCost(branchId: string, from: string, to: string): Promise<{ rows: CostRow[]; vatEstimated: boolean }> {
  const [days, sales] = await Promise.all([
    fetchAll<CostDay>('v_daily_food_cost', '*', branchId, from, to),
    listSales(branchId, from, to),
  ])
  const agg = new Map<string, { rev: number; vat: number }>()
  for (const s of sales) {
    const cur = agg.get(s.branch_id) ?? { rev: 0, vat: 0 }
    cur.rev += Number(s.revenue); cur.vat += Number(s.vat ?? 0)
    agg.set(s.branch_id, cur)
  }
  let vatEstimated = false
  const share = (b: string): number => {
    const a = agg.get(b)
    if (a && a.rev > 0 && a.vat > 0) return a.vat / a.rev
    vatEstimated = true
    return DEFAULT_VAT_SHARE
  }
  const rows: CostRow[] = days.map((r) => ({ ...r, revenue_ex: Number(r.revenue) * (1 - share(r.branch_id)) }))
  return { rows, vatEstimated }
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

/**
 * Food cost % = giá vốn NVL theo công thức (iPOS Inventory, báo cáo D01 Giá thành sản phẩm)
 * nhân số lượng bán từng món (D05), chia doanh thu chưa VAT. Cả hai vế đều chưa VAT.
 */
export default function FoodCost() {
  const { branches } = useAuth()
  const [range, setRange] = useDateRange()
  const [branch, setBranch] = useState('')
  const [tab, setTab] = useState<'source' | 'store' | 'day' | 'item'>('source')
  const fc = useAsync(() => loadFoodCost('', range.from, range.to), [range.from, range.to])
  const items = useAsync(
    () => (tab === 'item' ? fetchAll<CostItem>('v_item_food_cost', 'branch_id,source,item_code,item_name,qty,revenue,unit_cost,cost', '', range.from, range.to) : Promise.resolve([] as CostItem[])),
    [range.from, range.to, tab],
  )
  const branchName = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches])

  const rows = useMemo(() => (fc.data?.rows ?? []).filter((r) => !branch || r.branch_id === branch), [fc.data, branch])
  const t = useMemo(() => foodCostTotals(rows), [rows])

  const group = (key: (r: CostRow) => string) => {
    const m = new Map<string, { revenueEx: number; cost: number; noCost: number }>()
    for (const r of rows) {
      const k = key(r)
      const cur = m.get(k) ?? { revenueEx: 0, cost: 0, noCost: 0 }
      cur.revenueEx += r.revenue_ex; cur.cost += Number(r.cost); cur.noCost += Number(r.revenue_no_cost)
      m.set(k, cur)
    }
    return [...m.entries()].map(([k, v]) => ({ k, ...v, p: v.revenueEx ? v.cost / v.revenueEx : 0 }))
  }
  const bySource = useMemo(() => group((r) => r.source).sort((a, b) => b.revenueEx - a.revenueEx), [rows])
  const byStore = useMemo(() => group((r) => r.branch_id).sort((a, b) => b.revenueEx - a.revenueEx), [rows])
  const byDay = useMemo(() => group((r) => r.sale_date).sort((a, b) => a.k.localeCompare(b.k)), [rows])

  const byItem = useMemo(() => {
    const m = new Map<string, { name: string; qty: number; revenue: number; cost: number; noCost: boolean }>()
    for (const x of (items.data ?? []).filter((r) => !branch || r.branch_id === branch)) {
      const cur = m.get(x.item_code) ?? { name: x.item_name ?? '', qty: 0, revenue: 0, cost: 0, noCost: false }
      cur.qty += Number(x.qty); cur.revenue += Number(x.revenue); cur.cost += Number(x.cost ?? 0)
      if (x.unit_cost == null && Number(x.revenue) > 0) cur.noCost = true
      if (!cur.name && x.item_name) cur.name = x.item_name
      m.set(x.item_code, cur)
    }
    return [...m.entries()].map(([code, v]) => ({ code, ...v })).sort((a, b) => b.cost - a.cost || b.revenue - a.revenue)
  }, [items.data, branch])

  async function exportFile() {
    await exportXlsx(
      `food-cost-${range.from}_${range.to}`,
      ['Ngày', 'Chi nhánh', 'Nguồn', 'Doanh thu có VAT (D05)', 'Doanh thu chưa VAT', 'Cost NVL chưa VAT', 'Cost % chưa VAT', 'Doanh thu chưa có cost', 'Giá vốn tháng'],
      rows.map((r) => [vnDate(r.sale_date), branchName.get(r.branch_id) ?? '', r.source, Number(r.revenue), Math.round(r.revenue_ex), Number(r.cost), r.revenue_ex ? Number(r.cost) / r.revenue_ex : '', Number(r.revenue_no_cost), r.cost_month ?? '']),
    )
  }

  const pctCell = (p: number, base: number) => (
    <td className="num"><b style={{ color: base ? foodCostTone(p) : undefined }}>{base ? pct(p) : '—'}</b></td>
  )

  return (
    <div className="stack">
      <PageHead
        controls={<DateRangePicker value={range} onChange={setRange} />}
        eyebrow="Kho & hàng hoá"
        title="Food cost %"
        sub="Giá vốn nguyên vật liệu theo công thức (iPOS Inventory · báo cáo D01) nhân số lượng bán từng món (iPOS D05), chia doanh thu. Cả cost và doanh thu đều tính CHƯA VAT."
        right={<button className="mem-btn" onClick={() => void exportFile()} disabled={!rows.length}><IconDownload /> Xuất Excel</button>}
      />

      <div className="mem-card stack">
        <div className="mem-grid-4">
          <div>
            <div className="mem-caption">Food cost % (chưa VAT)</div>
            <div className="mem-kpi" style={{ color: t.revenueEx ? foodCostTone(t.p) : undefined }}>{t.revenueEx ? pct(t.p) : '—'}</div>
            <div className="mem-caption">Tốt ≤ {pct(FOOD_COST_GOOD)} · cao &gt; {pct(FOOD_COST_HIGH)}</div>
          </div>
          <div><div className="mem-caption">Cost nguyên vật liệu (chưa VAT)</div><div className="mem-kpi">{money(t.cost)}</div><div className="mem-caption">Theo công thức, chưa gồm hao hụt</div></div>
          <div><div className="mem-caption">Doanh thu chưa VAT</div><div className="mem-kpi">{money(t.revenueEx)}</div><div className="mem-caption">Có VAT {money(t.revenue)}{fc.data?.vatEstimated ? ' · VAT tạm tính 8% (chưa có A02)' : ''}</div></div>
          <div><div className="mem-caption">Doanh thu chưa có cost</div><div className="mem-kpi">{money(t.noCost)}</div><div className="mem-caption">{t.revenue ? `${pct(t.noCost / t.revenue)} doanh thu · combo, phí ship…` : ''}</div></div>
        </div>
        {t.months.length > 0 && (
          <div className="mem-caption">Giá vốn đang dùng: {t.months.map((m) => monthLabel(m.slice(0, 7))).join(', ')}. Tháng chưa có báo cáo D01 sẽ tạm dùng giá vốn của tháng gần nhất trước đó.</div>
        )}

        <div className="row">
          <div className="seg" role="tablist" aria-label="Cách xem food cost">
            <button role="tab" aria-selected={tab === 'source'} className={tab === 'source' ? 'on' : ''} onClick={() => setTab('source')}>Theo nguồn</button>
            <button role="tab" aria-selected={tab === 'store'} className={tab === 'store' ? 'on' : ''} onClick={() => setTab('store')}>Theo cửa hàng</button>
            <button role="tab" aria-selected={tab === 'day'} className={tab === 'day' ? 'on' : ''} onClick={() => setTab('day')}>Theo ngày</button>
            <button role="tab" aria-selected={tab === 'item'} className={tab === 'item' ? 'on' : ''} onClick={() => setTab('item')}>Theo món</button>
          </div>
          <select className="input" style={{ width: 'auto' }} value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Lọc theo cửa hàng">
            <option value="">Tất cả cửa hàng</option>
            {branches.filter((b) => b.name.trim().toUpperCase() !== 'CÔNG TY').map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>

        {fc.loading ? <Loading /> : fc.error ? <ErrorBox error={fc.error} retry={fc.reload} /> : rows.length === 0 ? (
          <Empty title="Chưa có dữ liệu bán theo món trong khoảng ngày này" hint="Dữ liệu được Apps Script đẩy từ file D05 mỗi sáng. Nếu trống, kiểm tra script D05_items_to_supabase đã cài và đã chạy backfillItems()." />
        ) : tab === 'item' ? (
          items.loading ? <Loading /> : items.error ? <ErrorBox error={items.error} retry={items.reload} /> : (
            <>
              <div className="mem-caption">Xếp theo tổng cost NVL. Món chính không gồm phần xôi nền, topping, ly/hộp: các phần này là dòng riêng (giá bán 0đ), nên xem % đúng ở tab Theo nguồn hoặc Theo cửa hàng. Doanh thu ở bảng này là giá có VAT.</div>
              <div className="table-wrap">
                <table className="tbl">
                  <thead><tr><th>Món</th><th className="num">SL</th><th className="num">Cost/phần</th><th className="num">Cost NVL</th><th className="num">Doanh thu (có VAT)</th><th className="num">Tỉ trọng cost</th></tr></thead>
                  <tbody>
                    {byItem.slice(0, 150).map((x) => (
                      <tr key={x.code}>
                        <td>{x.name || x.code} <span className="mem-caption">{x.code}</span>{x.noCost && <span className="mem-caption" style={{ color: 'var(--danger, #c62828)' }}> · chưa có cost</span>}</td>
                        <td className="num">{num(x.qty)}</td>
                        <td className="num">{x.qty ? money(x.cost / x.qty) : '—'}</td>
                        <td className="num"><b>{money(x.cost)}</b></td>
                        <td className="num">{money(x.revenue)}</td>
                        <td className="num">{pct(t.cost ? x.cost / t.cost : 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>{tab === 'source' ? 'Nguồn' : tab === 'store' ? 'Cửa hàng' : 'Ngày'}</th><th className="num">Doanh thu chưa VAT</th><th className="num">Cost NVL</th><th className="num">Cost %</th><th className="num">Chưa có cost</th></tr></thead>
              <tbody>
                {(tab === 'source' ? bySource : tab === 'store' ? byStore : byDay).map((r) => (
                  <tr key={r.k}>
                    <td>{tab === 'store' ? <b>{branchName.get(r.k) ?? '—'}</b> : tab === 'day' ? vnDate(r.k) : r.k}</td>
                    <td className="num">{money(r.revenueEx)}</td>
                    <td className="num">{money(r.cost)}</td>
                    {pctCell(r.p, r.revenueEx)}
                    <td className="num">{r.noCost ? money(r.noCost) : ''}</td>
                  </tr>
                ))}
                <tr className="total"><td><b>Tổng</b></td><td className="num"><b>{money(t.revenueEx)}</b></td><td className="num"><b>{money(t.cost)}</b></td>{pctCell(t.p, t.revenueEx)}<td className="num">{t.noCost ? money(t.noCost) : ''}</td></tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
