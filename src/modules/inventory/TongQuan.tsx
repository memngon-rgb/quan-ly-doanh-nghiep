import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { money, monthRange, num, pct, thisMonth, vnDate } from '../../core/format'
import { Empty, ErrorBox, Loading, PageHead, useAsync } from '../../core/ui'
import { FOOD_COST_HIGH, foodCostTone, loadMonthFoodPct } from './FoodCost'
import { DAY, dt, lastSync, loadCosts, loadItemClasses, loadPurchases, loadRecipes, prevMonthOf } from './invData'
import { ALERT_PCT, WAREHOUSES, STOCK_GROUPS, costTable, dishImpacts, impactOf, itemGroup, priceChanges, stockGroup } from './invLogic'
import Stock from './Stock'

async function load() {
  const { run, month } = await lastSync()
  const months = month ? [month, prevMonthOf(month)] : []
  if (!run) return null
  const [costs, lines, recipes, classes] = await Promise.all([
    loadCosts(months), loadPurchases(new Date(Date.now() - 120 * DAY).toISOString()), loadRecipes(), loadItemClasses(),
  ])
  return { run, month, prev: months[1] ?? null, costs, lines, recipes, classes }
}

const th = { textAlign: 'center' as const }
const price = (v: number) => (v >= 100 ? num(v) : v.toLocaleString('vi-VN', { maximumFractionDigits: 2 }))

/**
 * Tổng quan hàng hoá: tình hình tháng này trên một trang — food cost, nhập hàng, tồn kho,
 * NVL vừa tăng giá (kèm món bị ảnh hưởng, dự báo), công thức mới. Chi tiết nằm ở Giá NVL và Giá vốn & food cost.
 */
export default function TongQuan() {
  const d = useAsync(load, [])
  const fcQ = useAsync(() => { const r = monthRange(thisMonth()); return loadMonthFoodPct(r.from, r.to).catch(() => null) }, [])
  const [showStock, setShowStock] = useState(false)
  const data = d.data
  const ym = thisMonth()
  const ml = `${ym.slice(5, 7)}/${ym.slice(0, 4)}`

  const active = useMemo(() => (data?.recipes ?? []).filter((r) => r.active), [data])
  const ups = useMemo(() => {
    if (!data) return []
    return priceChanges(data.lines)
      .filter((c) => itemGroup(c.cls, c.item_id) === 'nvl' && c.pct != null && c.pct >= ALERT_PCT && c.prev && Date.now() - +new Date(c.last.date) < 7 * DAY)
      .sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0))
      .map((c) => {
        const dishes = dishImpacts(impactOf(c.item_id, c.unit, c.last.price - c.prev!.price, active), active).filter((i) => i.delta != null)
        return { c, dishes: dishes.sort((a, b) => b.delta! - a.delta!) }
      })
  }, [data, active])
  const monthLines = useMemo(() => (data?.lines ?? []).filter((l) => l.gr_date.slice(0, 7) === ym), [data, ym])
  const bySupplier = useMemo(() => {
    const m = new Map<string, { amt: number; grs: Set<string> }>()
    for (const l of monthLines) {
      const k = l.supplier_name || '—'
      const a = m.get(k) ?? { amt: 0, grs: new Set<string>() }
      a.amt += Number(l.amount ?? 0); a.grs.add(l.gr_id)
      m.set(k, a)
    }
    return [...m.entries()].map(([k, v]) => ({ k, amt: v.amt, n: v.grs.size })).sort((a, b) => b.amt - a.amt)
  }, [monthLines])
  const purchaseTotal = bySupplier.reduce((s, x) => s + x.amt, 0)
  // tồn đầu tháng từng kho, chia theo nhóm hàng (loại hàng Inventory)
  const byWh = useMemo(() => WAREHOUSES.map((w) => {
    const rs = (data?.costs ?? []).filter((c) => c.month === data?.month && c.warehouse_id === w.id)
    const g: Record<string, number> = {}
    for (const r of rs) {
      const k = stockGroup(r.item_id, data!.classes)
      g[k] = (g[k] ?? 0) + Number(r.opening_value ?? 0)
    }
    return { ...w, g, open: rs.reduce((s, r) => s + Number(r.opening_value ?? 0), 0), rec: rs.reduce((s, r) => s + Number(r.receipt_value ?? 0), 0) }
  }).filter((w) => w.open || w.rec), [data])
  const groupCols = STOCK_GROUPS.filter((gr) => byWh.some((w) => w.g[gr.id]))
  const stockTotal = byWh.reduce((s, w) => s + w.open, 0)
  const dishUp = useMemo(() => (data ? costTable(data.costs, data.month, data.prev) : [])
    .filter((c) => c.kind === 'mon' && c.pct != null && c.pct >= 0.03)
    .sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0)).slice(0, 6), [data])
  const newRecipes = active.filter((r) => r.ivt_created_at && Date.now() - +new Date(r.ivt_created_at) < 30 * DAY)
    .sort((a, b) => (b.ivt_created_at ?? '').localeCompare(a.ivt_created_at ?? ''))
  const fcT = fcQ.data

  return (
    <div className="stack">
      <PageHead title="Tổng quan hàng hoá" sub={`Tình hình hàng hoá tháng ${ml}: food cost, nhập hàng, tồn kho, NVL vừa tăng giá và công thức mới.`} />
      {d.loading ? <Loading /> : d.error ? <ErrorBox error={d.error} retry={d.reload} /> : !data?.run ? (
        <Empty title="Chưa có dữ liệu Inventory" hint="Chạy migration 0042 trong Supabase, rồi chạy skill cập nhật Inventory trên máy Mac." />
      ) : (
        <>
          <div className="mem-card stack">
            <div className="mem-caption">Inventory tính giá vốn {dt(data.run.cost_run_at)} · cập nhật lên workspace {dt(data.run.ran_at)}</div>
            <div className="mem-grid-4">
              <div>
                <div className="mem-caption">Food cost % tháng {ml}</div>
                <div className="mem-kpi" style={{ color: fcT?.revenueEx ? foodCostTone(fcT.p) : undefined }}>{fcQ.loading ? '…' : fcT?.revenueEx ? pct(fcT.p) : '—'}</div>
                <Link className="mem-caption" to="/kho/gia-von">Xem từng món</Link>
              </div>
              <div><div className="mem-caption">Nhập hàng tháng {ml}</div><div className="mem-kpi">{money(purchaseTotal)}</div><div className="mem-caption">{num(new Set(monthLines.map((l) => l.gr_id)).size)} phiếu, chưa VAT</div></div>
              <div><div className="mem-caption">Tồn kho đầu tháng</div><div className="mem-kpi">{money(stockTotal)}</div><div className="mem-caption">{byWh.length} kho</div></div>
              <div>
                <div className="mem-caption">NVL tăng giá ≥ {pct(ALERT_PCT)} (7 ngày)</div>
                <div className="mem-kpi" style={{ color: ups.length ? 'var(--danger, #c62828)' : undefined }}>{ups.length}</div>
                <Link className="mem-caption" to="/kho/gia-nvl">Xem giá NVL</Link>
              </div>
            </div>
          </div>

          <div className="mem-card stack">
            <div style={{ fontWeight: 800 }}>Cần chú ý</div>
            {ups.length === 0 && dishUp.length === 0 ? <div className="mem-caption">Không có NVL nào tăng giá ≥ {pct(ALERT_PCT)} trong 7 ngày, giá vốn món ổn định.</div> : (
              <div className="mem-grid-3">
                {ups.slice(0, 6).map(({ c, dishes }) => (
                  <div key={c.item_id} className="stack" style={{ gap: 3, border: '1px solid var(--mem-line, #e3e8e2)', borderRadius: 12, padding: '10px 12px' }}>
                    <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                      <b style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.item_name}</b>
                      <b style={{ color: 'var(--danger, #c62828)' }}>+{pct(c.pct ?? 0)}</b>
                    </div>
                    <div className="mem-caption">{price(c.prev!.price)} → {price(c.last.price)} đ/{c.unit} · {vnDate(c.last.date.slice(0, 10))} · {dishes.length} món dùng</div>
                    {dishes.length > 0 && <div className="mem-caption">Dự báo: {dishes.slice(0, 2).map((x) => `${x.recipe.item_name} +${num(x.delta!)}đ`).join(', ')}</div>}
                  </div>
                ))}
                {dishUp.length > 0 && (
                  <div className="stack" style={{ gap: 3, border: '1px solid var(--mem-line, #e3e8e2)', borderRadius: 12, padding: '10px 12px' }}>
                    <b>Món giá vốn tăng so tháng trước</b>
                    {dishUp.map((c) => (
                      <div key={c.item_id} className="row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap', fontSize: 13 }}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.item_name}</span>
                        <span style={{ color: (c.pct ?? 0) >= ALERT_PCT ? 'var(--danger, #c62828)' : undefined }}>+{pct(c.pct ?? 0)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            {fcT && fcT.revenueEx > 0 && fcT.p > FOOD_COST_HIGH && <div style={{ color: 'var(--danger, #c62828)' }}>Food cost tháng này đang trên {pct(FOOD_COST_HIGH)}.</div>}
          </div>

          <div className="stack">
            <div className="mem-card stack">
              <div style={{ fontWeight: 800 }}>Nhập hàng tháng {ml} theo nhà cung cấp</div>
              {bySupplier.length === 0 ? <div className="mem-caption">Chưa có phiếu nhập trong tháng.</div> : (
                <div className="table-wrap">
                  <table className="tbl keep">
                    <thead><tr><th style={th}>Nhà cung cấp</th><th style={th}>Số phiếu</th><th style={th}>Tiền chưa VAT</th><th style={th}>Tỉ trọng</th></tr></thead>
                    <tbody>
                      {bySupplier.slice(0, 10).map((s) => (
                        <tr key={s.k}><td style={{ whiteSpace: 'nowrap' }}>{s.k}</td><td className="num">{s.n}</td><td className="num">{num(s.amt)}</td><td className="num">{pct(purchaseTotal ? s.amt / purchaseTotal : 0)}</td></tr>
                      ))}
                      <tr className="total"><td><b>Tổng</b></td><td /><td className="num"><b>{num(purchaseTotal)}</b></td><td /></tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div className="mem-card stack">
              <div style={{ fontWeight: 800 }}>Công thức mới (30 ngày)</div>
              {newRecipes.length === 0 ? <div className="mem-caption">Không có công thức mới. Đang dùng {active.length} công thức.</div> : (
                <div className="table-wrap">
                  <table className="tbl keep">
                    <thead><tr><th style={th}>Món</th><th style={th}>Kênh</th><th style={th}>Số NVL</th><th style={th}>Ngày tạo</th></tr></thead>
                    <tbody>
                      {newRecipes.slice(0, 10).map((r) => (
                        <tr key={r.recipe_id}><td style={{ whiteSpace: 'nowrap' }}>{r.item_name}</td><td>{r.channel ?? 'Mọi kênh'}</td><td className="num">{r.lines.length}</td><td className="num">{vnDate(r.ivt_created_at!.slice(0, 10))}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          <div className="mem-card stack">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div style={{ fontWeight: 800 }}>Tồn kho đầu tháng theo kho</div>
              <button className="mem-btn mem-btn-sm" onClick={() => setShowStock(!showStock)}>{showStock ? 'Thu gọn' : 'Xem từng mặt hàng'}</button>
            </div>
            {!showStock ? (
              <div className="table-wrap">
                <table className="tbl keep">
                  <thead><tr>
                    <th style={th}>Nhóm hàng</th>
                    {byWh.map((w) => <th key={w.id} style={th}>{w.name}</th>)}
                    <th style={th}>Tổng</th><th style={th}>Tỉ trọng</th>
                  </tr></thead>
                  <tbody>
                    {groupCols.map((gr) => {
                      const sum = byWh.reduce((s, w) => s + (w.g[gr.id] ?? 0), 0)
                      return (
                        <tr key={gr.id}>
                          <td style={{ whiteSpace: 'nowrap' }}>{gr.name}</td>
                          {byWh.map((w) => <td key={w.id} className="num">{w.g[gr.id] ? num(w.g[gr.id]) : '—'}</td>)}
                          <td className="num"><b>{num(sum)}</b></td>
                          <td className="num">{stockTotal ? pct(sum / stockTotal) : '—'}</td>
                        </tr>
                      )
                    })}
                    <tr className="total">
                      <td><b>Tổng tồn đầu tháng</b></td>
                      {byWh.map((w) => <td key={w.id} className="num"><b>{num(w.open)}</b></td>)}
                      <td className="num"><b>{num(stockTotal)}</b></td><td />
                    </tr>
                    <tr>
                      <td className="mem-caption" style={{ whiteSpace: 'nowrap' }}>Nhập kho trong tháng (gồm chuyển kho, sản xuất)</td>
                      {byWh.map((w) => <td key={w.id} className="num mem-caption">{num(w.rec)}</td>)}
                      <td className="num mem-caption">{num(byWh.reduce((s, w) => s + w.rec, 0))}</td><td />
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : <Stock embedded />}
            <div className="mem-caption">Tồn đầu tháng là tồn cuối tháng trước sau kiểm kê trên Inventory. Nhóm theo loại hàng trên Inventory; hàng chưa có loại (chưa từng có phiếu nhập) đoán theo mã hàng, còn lại xếp vào "Khác, chưa rõ loại".</div>
          </div>
        </>
      )}
    </div>
  )
}
