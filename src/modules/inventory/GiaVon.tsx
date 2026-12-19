import { useMemo, useState } from 'react'
import { useAuth } from '../../core/auth'
import { BranchSelect, pickBranchOrAll } from '../../core/BranchSelect'
import { MonthNav } from '../../core/DateRange'
import { exportXlsx } from '../../core/excel'
import { money, monthRange, num, pct, shiftMonth, thisMonth } from '../../core/format'
import { IconDownload } from '../../core/icons'
import { isDemo, sb } from '../../core/supabase'
import { Empty, ErrorBox, Loading, PageHead, useAsync } from '../../core/ui'
import { listSales } from '../finance/api'
import { FOOD_COST_GOOD, FOOD_COST_HIGH, foodCostTone } from './FoodCost'
import { loadCosts, loadRecipes, loadSoldCodes } from './invData'
import { WAREHOUSES, recipeFor, warehouseOfBranch, type Recipe } from './invLogic'
import { RecipeTable, calcRecipe, makeCostLookup } from './RecipeView'

interface ItemDay {
  branch_id: string
  sale_date: string
  source: string
  item_code: string
  item_name: string | null
  qty: number
  revenue: number
  unit_cost: number | null
  cost: number | null
  cost_source?: string | null
}

const DEFAULT_VAT_SHARE = 0.08 / 1.08

/** Bán theo món gộp theo tháng kèm giá vốn (view 0045); chưa chạy 0045 thì đọc view theo ngày (chậm hơn) */
async function fetchItems(from: string, to: string): Promise<ItemDay[]> {
  if (isDemo) return []
  const page = async (view: string, col: string) => {
    const out: ItemDay[] = []
    for (let p = 0; ; p++) {
      const { data, error } = await sb().from(view).select('*').gte(col, from).lte(col, to).order(col).range(p * 1000, p * 1000 + 999)
      if (error) throw error
      out.push(...((data ?? []) as any[]).map((r) => ({ ...r, sale_date: r.sale_date ?? r.month })))
      if ((data?.length ?? 0) < 1000) break
    }
    return out
  }
  try {
    return await page('v_item_food_cost_month', 'month')
  } catch (e) {
    if (!/schema cache|does not exist/i.test(String((e as { message?: string })?.message ?? e))) throw e
    return fallbackItems(from, to)
  }
}

/** Dự phòng khi chưa chạy 0045: gộp fin_item_sales theo tháng, giá vốn D01 (cùng luật cũ: chi nhánh → bình quân mọi chi nhánh) */
async function fallbackItems(from: string, to: string): Promise<ItemDay[]> {
  const rows: { branch_id: string; sale_date: string; source: string; item_code: string; item_name: string | null; qty: number; revenue: number }[] = []
  // đọc song song từng trang 1000 dòng cho nhanh
  const { count, error: ce } = await sb().from('fin_item_sales').select('item_code', { count: 'exact', head: true }).gte('sale_date', from).lte('sale_date', to)
  if (ce) throw ce
  const pages = await Promise.all(Array.from({ length: Math.ceil((count ?? 0) / 1000) }, async (_, p) => {
    const { data, error } = await sb().from('fin_item_sales').select('branch_id,sale_date,source,item_code,item_name,qty,revenue')
      .gte('sale_date', from).lte('sale_date', to).order('sale_date').order('branch_id').order('source').order('item_code').range(p * 1000, p * 1000 + 999)
    if (error) throw error
    return (data ?? []) as typeof rows
  }))
  pages.forEach((x) => rows.push(...x))
  const { data: cm, error } = await sb().from('fin_item_cost_monthly').select('branch_id,month,item_code,qty,material_cost').lte('month', to)
  if (error) throw error
  const own = new Map<string, { month: string; u: number }>(), all = new Map<string, { month: string; q: number; c: number }>()
  for (const c of (cm ?? []) as { branch_id: string; month: string; item_code: string; qty: number; material_cost: number }[]) {
    if (!(Number(c.qty) > 0)) continue
    const k = c.branch_id + '|' + c.item_code, o = own.get(k)
    if (!o || c.month > o.month) own.set(k, { month: c.month, u: Number(c.material_cost) / Number(c.qty) })
    const a = all.get(c.item_code + '|' + c.month) ?? { month: c.month, q: 0, c: 0 }
    a.q += Number(c.qty); a.c += Number(c.material_cost)
    all.set(c.item_code + '|' + c.month, a)
  }
  const unit = (b: string, code: string) => {
    const o = own.get(b + '|' + code)
    if (o) return o.u
    const xs = [...all.values()].filter((a) => all.get(code + '|' + a.month) === a).sort((x, y) => y.month.localeCompare(x.month))
    return xs.length ? xs[0].c / xs[0].q : null
  }
  const m = new Map<string, ItemDay>()
  for (const r of rows) {
    const mo = r.sale_date.slice(0, 7) + '-01'
    const k = [r.branch_id, mo, r.source, r.item_code].join('|')
    const a = m.get(k) ?? { branch_id: r.branch_id, sale_date: mo, source: r.source, item_code: r.item_code, item_name: r.item_name, qty: 0, revenue: 0, unit_cost: unit(r.branch_id, r.item_code), cost: 0, cost_source: 'd01' }
    a.qty += Number(r.qty); a.revenue += Number(r.revenue)
    a.cost = a.unit_cost == null ? null : Math.round(a.qty * a.unit_cost)
    m.set(k, a)
  }
  return [...m.values()]
}

async function load(ym: string) {
  const cur = monthRange(ym), prev = monthRange(shiftMonth(ym, -1))
  const [items, sales, recipes, costs, sold] = await Promise.all([
    fetchItems(prev.from, cur.to),
    listSales('', prev.from, cur.to),
    loadRecipes().catch(() => [] as Recipe[]),
    loadCosts([cur.from, prev.from]).catch(() => []),
    loadSoldCodes().catch(() => null),
  ])
  // tỉ lệ VAT theo chi nhánh × tháng (từ A02), để đưa doanh thu về chưa VAT
  const vat = new Map<string, { rev: number; vat: number }>()
  for (const s of sales) {
    const k = s.branch_id + '|' + s.sale_date.slice(0, 7)
    const a = vat.get(k) ?? { rev: 0, vat: 0 }
    a.rev += Number(s.revenue); a.vat += Number(s.vat ?? 0)
    vat.set(k, a)
  }
  return { items, vat, recipes, costs, sold, cur: cur.from, prev: prev.from }
}

interface Agg { code: string; name: string; qty: number; revenue: number; revEx: number; cost: number; noCost: boolean; d01: boolean }
const th = { textAlign: 'center' as const }
const ptsCell = (d: number | null) => (
  <td className="num" style={{ color: d == null ? undefined : d >= 0.02 ? 'var(--danger, #c62828)' : d <= -0.02 ? 'var(--ok, #2e7d32)' : undefined }}>
    {d == null ? '—' : (d > 0 ? '+' : '') + (Math.round(d * 1000) / 10).toLocaleString('vi-VN') + ' điểm'}
  </td>
)

/**
 * Giá vốn & food cost: mỗi món một dòng gồm giá bán, giá vốn/phần, % cost và biến động so tháng trước.
 * Giá vốn lấy từ iPOS Inventory (view v_item_food_cost, migration 0045); tháng chưa có Inventory thì tạm dùng D01 cũ.
 * % cost tính trên doanh thu CHƯA VAT để cùng cơ sở với giá vốn.
 */
export default function GiaVon() {
  const { branches, branchId } = useAuth()
  const isShop = (b: { name: string }) => b.name.trim().toUpperCase() !== 'CÔNG TY'
  const branch = pickBranchOrAll(branches.filter(isShop), branchId)
  const [ym, setYm] = useState(thisMonth())
  const [src, setSrc] = useState('')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'rev' | 'pct' | 'chg'>('rev')
  const [open, setOpen] = useState<string | null>(null)
  const [view, setView] = useState<'fc' | 'mon' | 'btp'>('fc')
  const [showOld, setShowOld] = useState(false)
  const d = useAsync(() => load(ym), [ym])

  const data = d.data
  const share = (b: string, m: string) => {
    const a = data?.vat.get(b + '|' + m)
    return a && a.rev > 0 && a.vat > 0 ? a.vat / a.rev : DEFAULT_VAT_SHARE
  }
  const sources = useMemo(() => [...new Set((data?.items ?? []).map((r) => r.source))].sort(), [data])

  const agg = useMemo(() => {
    const cur = new Map<string, Agg>(), prev = new Map<string, Agg>()
    if (!data) return { cur, prev }
    const ymCur = data.cur.slice(0, 7)
    for (const r of data.items) {
      if (branch && r.branch_id !== branch) continue
      if (src && r.source !== src) continue
      const m = r.sale_date.slice(0, 7)
      const target = m === ymCur ? cur : prev
      const a = target.get(r.item_code) ?? { code: r.item_code, name: r.item_name ?? r.item_code, qty: 0, revenue: 0, revEx: 0, cost: 0, noCost: false, d01: false }
      a.qty += Number(r.qty); a.revenue += Number(r.revenue)
      a.revEx += Number(r.revenue) * (1 - share(r.branch_id, m))
      a.cost += Number(r.cost ?? 0)
      if (r.unit_cost == null && Number(r.revenue) > 0) a.noCost = true
      if (r.cost_source === 'd01') a.d01 = true
      if (r.item_name) a.name = r.item_name
      target.set(r.item_code, a)
    }
    return { cur, prev }
  }, [data, branch, src])

  const tot = (m: Map<string, Agg>) => {
    let revenue = 0, revEx = 0, cost = 0, noCost = 0
    for (const a of m.values()) { revenue += a.revenue; revEx += a.revEx; cost += a.cost; if (a.noCost) noCost += a.revenue }
    return { revenue, revEx, cost, noCost, p: revEx ? cost / revEx : null }
  }
  const t = tot(agg.cur), tp = tot(agg.prev)
  const usesD01 = [...agg.cur.values()].some((a) => a.d01)

  const match = (s: string) => !q || s.toLowerCase().includes(q.trim().toLowerCase())
  const rows = [...agg.cur.values()]
    .filter((a) => a.revenue > 0 && match(a.name + ' ' + a.code))
    .map((a) => {
      const p = agg.prev.get(a.code)
      const pc = a.revEx && a.cost ? a.cost / a.revEx : null
      const pp = p && p.revEx && p.cost ? p.cost / p.revEx : null
      return { ...a, price: a.revenue / (a.qty || 1), unit: a.qty ? a.cost / a.qty : 0, pc, pp, chg: pc != null && pp != null ? pc - pp : null }
    })
    .sort((a, b) => (sort === 'pct' ? (b.pc ?? -1) - (a.pc ?? -1) : sort === 'chg' ? (b.chg ?? -9) - (a.chg ?? -9) : b.revenue - a.revenue))
  const extras = [...agg.cur.values()].filter((a) => a.revenue === 0 && a.qty > 0 && a.cost > 0 && match(a.name + ' ' + a.code)).sort((a, b) => b.cost - a.cost)
  const over = rows.filter((r) => r.pc != null && r.pc > FOOD_COST_HIGH).length

  // chi tiết công thức của một món (giá vốn NVL trong kho của chi nhánh, tháng đang xem)
  const bName = branches.find((b) => b.id === branch)?.name
  const wh = warehouseOfBranch(bName) ?? 'X55DRP288PVX'
  const cost = useMemo(() => makeCostLookup(data?.costs ?? [], data?.cur ?? ''), [data])
  const allRecipes = data?.recipes ?? []
  const detail = (code: string) => recipeFor(allRecipes, code, src || 'TẠI CHỖ', wh)

  // danh sách công thức (món bán / bán thành phẩm) để xem riêng
  // món không bán trong 6 tháng gần nhất (theo Fabi) thì ẩn khỏi danh sách công thức món
  const sold = data?.sold ?? null
  const unsold = (r: Recipe) => !!sold && !sold.codes.has(r.item_id)
  const isBtp = (r: Recipe) => /^BTP/i.test(r.item_id) || allRecipes.some((x) => x.active && x.lines.some((l) => l.id === r.item_id))
  const recipeRows = useMemo(() => {
    if (view === 'fc') return []
    return allRecipes
      .filter((r) => r.active && (view === 'btp') === isBtp(r) && (!r.warehouses.length || r.warehouses.includes(wh) || view === 'btp'))
      .filter((r) => view === 'btp' || showOld || !unsold(r))
      .filter((r) => match((r.item_name ?? '') + ' ' + r.item_id + ' ' + (r.code ?? '')))
      .map((r) => ({ r, total: calcRecipe(r, allRecipes, cost, wh).total }))
      .sort((x, y) => (x.r.item_name ?? '').localeCompare(y.r.item_name ?? '', 'vi') || (x.r.channel ?? '').localeCompare(y.r.channel ?? ''))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, data, wh, q, cost, showOld])
  const btpCount = useMemo(() => allRecipes.filter((r) => r.active && isBtp(r)).length, [data])
  const unsoldCount = useMemo(() => new Set(allRecipes.filter((r) => r.active && !isBtp(r) && unsold(r)).map((r) => r.item_id)).size, [data])
  const monCount = allRecipes.filter((r) => r.active && !isBtp(r) && !unsold(r)).length

  async function exportFile() {
    await exportXlsx(`gia-von-food-cost-${ym}`, ['Mã', 'Món', 'SL bán', 'Giá bán TB (có VAT)', 'Giá vốn/phần', '% cost (chưa VAT)', '% cost tháng trước', 'Tăng/giảm (điểm %)', 'Doanh thu có VAT', 'Cost NVL'],
      [...rows.map((r) => [r.code, r.name, r.qty, Math.round(r.price), Math.round(r.unit), r.pc ?? '', r.pp ?? '', r.chg ?? '', r.revenue, Math.round(r.cost)]),
        ...extras.map((r) => [r.code, r.name + ' (chọn thêm, giá 0đ)', r.qty, 0, Math.round(r.cost / r.qty), '', '', '', 0, Math.round(r.cost)])])
  }

  const ml = `${ym.slice(5, 7)}/${ym.slice(0, 4)}`
  return (
    <div className="stack">
      <PageHead
        title="Giá vốn & food cost"
        sub="Mỗi món: giá bán, giá vốn một phần, % cost và thay đổi so với tháng trước. Giá vốn lấy từ iPOS Inventory, % cost tính trên doanh thu chưa VAT."
        controls={<><MonthNav value={ym} onChange={setYm} /><BranchSelect only={isShop} all /></>}
        right={<button className="mem-btn" onClick={() => void exportFile()} disabled={!rows.length}><IconDownload /> Xuất Excel</button>}
      />
      <div className="seg" role="tablist" aria-label="Xem" style={{ alignSelf: 'flex-start' }}>
        <button className={view === 'fc' ? 'on' : ''} onClick={() => setView('fc')}>Food cost theo món</button>
        <button className={view === 'mon' ? 'on' : ''} onClick={() => { setView('mon'); setOpen(null) }}>Công thức món{data ? ` (${monCount})` : ''}</button>
        <button className={view === 'btp' ? 'on' : ''} onClick={() => { setView('btp'); setOpen(null) }}>Công thức bán thành phẩm{data ? ` (${btpCount})` : ''}</button>
      </div>
      {d.loading ? <Loading /> : d.error ? <ErrorBox error={d.error} retry={d.reload} /> : view !== 'fc' ? (
        <div className="mem-card stack">
          <div className="row">
            <input className="input" style={{ width: 220 }} placeholder={view === 'mon' ? 'Tìm món' : 'Tìm bán thành phẩm'} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm" />
            {view === 'mon' && sold && unsoldCount > 0 && (
              <label className="row" style={{ gap: 6, fontSize: 13 }} title={`Theo báo cáo bán hàng Fabi từ ${sold.from.split('-').reverse().join('/')}`}>
                <input type="checkbox" checked={showOld} onChange={(e) => setShowOld(e.target.checked)} /> Hiện cả món không bán 6 tháng ({unsoldCount})
              </label>
            )}
            <span className="mem-caption">Công thức lấy từ iPOS Inventory · giá vốn NVL tháng {ml} tại kho {view === 'btp' ? 'Bếp TT nếu có' : bName?.replace(/^.*CN /, '') ?? 'Cửu Long'} · bấm một dòng để xem định lượng</span>
          </div>
          {!allRecipes.length ? <Empty title="Chưa có công thức" hint="Chạy skill cập nhật Inventory để đưa công thức lên workspace." /> : recipeRows.length === 0 ? <Empty title="Không có công thức nào khớp" /> : (
            <div className="table-wrap">
              <table className="tbl keep">
                <thead><tr>
                  <th style={th}>{view === 'mon' ? 'Món' : 'Bán thành phẩm'}</th><th style={th}>{view === 'mon' ? 'Kênh' : 'Kho áp dụng'}</th><th style={th}>ĐVT</th>
                  <th style={th}>Số NVL</th><th style={th}>Giá vốn theo công thức</th><th style={th}>Áp dụng từ</th>
                </tr></thead>
                <tbody>
                  {recipeRows.map(({ r, total }) => {
                    const isOpen = open === r.recipe_id
                    return [
                      <tr key={r.recipe_id} onClick={() => setOpen(isOpen ? null : r.recipe_id)} style={{ cursor: 'pointer' }}>
                        <td style={{ whiteSpace: 'nowrap' }}><span aria-hidden style={{ display: 'inline-block', width: 14, color: 'var(--mem-muted)' }}>{isOpen ? '▾' : '▸'}</span>{r.item_name ?? r.item_id}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{view === 'mon' ? r.channel ?? 'Mọi kênh' : r.warehouses.length ? r.warehouses.map((w) => WAREHOUSES.find((x) => x.id === w)?.name ?? w).join(', ') : 'Mọi kho'}</td>
                        <td>{r.unit ?? '—'}</td>
                        <td className="num">{r.lines.length}</td>
                        <td className="num">{total ? num(total) : '—'}</td>
                        <td className="num">{r.from_date ? r.from_date.slice(8, 10) + '/' + r.from_date.slice(5, 7) + '/' + r.from_date.slice(0, 4) : '—'}</td>
                      </tr>,
                      isOpen && (
                        <tr key={r.recipe_id + '-x'} className="sub"><td colSpan={6} style={{ maxWidth: 0, overflowX: 'auto' }}>
                          <RecipeTable recipe={r} recipes={allRecipes} cost={cost} wh={view === 'btp' ? 'KBTT' : wh} />
                        </td></tr>
                      ),
                    ]
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="mem-caption">Giá vốn theo công thức = định lượng × giá vốn Inventory của từng NVL trong tháng. Số này để đối chiếu; giá vốn dùng tính food cost vẫn là số Inventory tính sẵn.</div>
        </div>
      ) : !agg.cur.size ? (
        <Empty title={`Chưa có dữ liệu bán theo món tháng ${ml}`} hint="Bán theo món lấy từ D05, giá vốn lấy từ Inventory." />
      ) : (
        <div className="mem-card stack">
          <div className="mem-grid-4">
            <div>
              <div className="mem-caption">Food cost % tháng trước</div>
              <div className="mem-kpi">{tp.p != null ? pct(tp.p) : '—'}</div>
              <div className="mem-caption">Tốt ≤ {pct(FOOD_COST_GOOD)} · cao &gt; {pct(FOOD_COST_HIGH)}</div>
            </div>
            <div>
              <div className="mem-caption">Food cost % tháng {ml}</div>
              <div className="mem-kpi" style={{ color: t.p != null ? foodCostTone(t.p) : undefined }}>{t.p != null ? pct(t.p) : '—'}</div>
              <div className="mem-caption">{t.p != null && tp.p != null ? `${t.p >= tp.p ? 'Tăng' : 'Giảm'} ${(Math.round(Math.abs(t.p - tp.p) * 1000) / 10).toLocaleString('vi-VN')} điểm % so tháng trước` : ''}</div>
            </div>
            <div><div className="mem-caption">Cost NVL / doanh thu chưa VAT</div><div className="mem-kpi">{money(t.cost)}</div><div className="mem-caption">trên {money(t.revEx)}</div></div>
            <div>
              <div className="mem-caption">Món có % cost &gt; {pct(FOOD_COST_HIGH)}</div>
              <div className="mem-kpi" style={{ color: over ? 'var(--danger, #c62828)' : undefined }}>{over}</div>
              <div className="mem-caption">{t.noCost ? `Chưa có giá vốn: ${money(t.noCost)} doanh thu` : 'Món nào cũng có giá vốn'}</div>
            </div>
          </div>
          {usesD01 && <div className="mem-caption">Một số món chưa có giá vốn Inventory tháng này, đang tạm dùng giá vốn D01 cũ.</div>}

          <div className="row">
            <div className="seg" role="tablist" aria-label="Kênh bán">
              <button className={src === '' ? 'on' : ''} onClick={() => setSrc('')}>Mọi kênh</button>
              {sources.map((s) => <button key={s} className={src === s ? 'on' : ''} onClick={() => setSrc(s)}>{s}</button>)}
            </div>
            <select className="input" style={{ width: 'auto' }} value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sắp xếp">
              <option value="rev">Doanh thu cao trước</option>
              <option value="pct">% cost cao trước</option>
              <option value="chg">% cost tăng nhiều trước</option>
            </select>
            <input className="input" style={{ width: 200 }} placeholder="Tìm món" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm món" />
          </div>

          <div className="table-wrap">
            <table className="tbl keep">
              <thead><tr>
                <th style={th}>Món</th><th style={th}>SL bán</th><th style={th}>Giá bán TB</th><th style={th}>Giá vốn/phần</th>
                <th style={th}>% cost tháng trước</th><th style={th}>% cost {ml}</th><th style={th}>Tăng/giảm</th><th style={th}>Doanh thu</th>
              </tr></thead>
              <tbody>
                {rows.map((r) => {
                  const isOpen = open === r.code
                  const det = isOpen ? detail(r.code) : null
                  return [
                    <tr key={r.code} onClick={() => setOpen(isOpen ? null : r.code)} style={{ cursor: 'pointer' }}>
                      <td style={{ whiteSpace: 'nowrap' }}><span aria-hidden style={{ display: 'inline-block', width: 14, color: 'var(--mem-muted)' }}>{isOpen ? '▾' : '▸'}</span>{r.name}{r.noCost && <span className="mem-caption" style={{ color: 'var(--danger, #c62828)' }}> · chưa có giá vốn</span>}</td>
                      <td className="num">{num(r.qty)}</td>
                      <td className="num">{num(r.price)}</td>
                      <td className="num">{r.unit ? num(r.unit) : '—'}</td>
                      <td className="num">{r.pp != null ? pct(r.pp) : '—'}</td>
                      <td className="num"><b style={{ color: r.pc != null ? foodCostTone(r.pc) : undefined }}>{r.pc != null ? pct(r.pc) : '—'}</b></td>
                      {ptsCell(r.chg)}
                      <td className="num">{num(r.revenue)}</td>
                    </tr>,
                    isOpen && (
                      <tr key={r.code + '-x'} className="sub">
                        <td colSpan={8}>
                          {!det ? (data?.recipes.length ? 'Chưa có công thức trên Inventory cho món này.' : 'Chưa có công thức: cần đồng bộ Inventory lên workspace trước.') : (
                            <div className="stack" style={{ gap: 6 }}>
                              <div className="mem-caption">Công thức {det.channel ?? 'mọi kênh'} · giá vốn NVL tại kho {bName?.replace(/^.*CN /, '') ?? 'Cửu Long'}, tháng {ml} · dòng có ▸ là bán thành phẩm, bấm để xem công thức của nó</div>
                              <RecipeTable recipe={det} recipes={allRecipes} cost={cost} wh={wh} />
                            </div>
                          )}
                        </td>
                      </tr>
                    ),
                  ]
                })}
                <tr className="total">
                  <td><b>Tổng</b></td><td /><td /><td />
                  <td className="num">{tp.p != null ? pct(tp.p) : '—'}</td>
                  <td className="num"><b style={{ color: t.p != null ? foodCostTone(t.p) : undefined }}>{t.p != null ? pct(t.p) : '—'}</b></td>
                  {ptsCell(t.p != null && tp.p != null ? t.p - tp.p : null)}
                  <td className="num"><b>{num(t.revenue)}</b></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="mem-caption">Giá bán TB là doanh thu có VAT chia số phần. % cost = giá vốn chia doanh thu chưa VAT. Bấm một món để xem công thức và giá từng NVL.</div>

          {extras.length > 0 && (
            <>
              <div style={{ fontWeight: 800, marginTop: 8 }}>Phần chọn thêm giá 0đ</div>
              <div className="mem-caption">Xôi nền, trứng, nước chấm… bán kèm món chính nên không có doanh thu riêng. Cost của chúng đã tính trong % tổng ở trên.</div>
              <div className="table-wrap">
                <table className="tbl keep">
                  <thead><tr><th style={th}>Phần chọn thêm</th><th style={th}>SL</th><th style={th}>Giá vốn/phần</th><th style={th}>Cost NVL</th></tr></thead>
                  <tbody>
                    {extras.map((r) => (
                      <tr key={r.code}>
                        <td style={{ whiteSpace: 'nowrap' }}>{r.name}</td>
                        <td className="num">{num(r.qty)}</td>
                        <td className="num">{num(r.cost / r.qty)}</td>
                        <td className="num">{num(r.cost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
