import { Fragment, useMemo, useState } from 'react'
import { useAuth } from '../../core/auth'
import { MonthNav } from '../../core/DateRange'
import { addDays, monthLabel, monthRange, money, shiftMonth, thisMonth, today, vnDate } from '../../core/format'
import { Empty, ErrorBox, Loading, useAsync } from '../../core/ui'
import { isStore } from './PhotoBits'
import { listMeters, listUtilityMonths, type Meter, type UtilityMonth } from './api'
import { dailyUse } from './utility'

const DEFAULT_KWH_PRICE = 3870
const MONTHS = 6
const nf = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 })
const nf1 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 })
const shortName = (n: string) => n.replace(/^.*?CN\s*/i, '').trim() || n

/** Số điện nước của một chi nhánh trong một tháng: theo tiền đã chốt, hoặc ước tính từ chỉ số khi chưa chốt. */
interface Cell {
  kwh: number | null; m3: number | null; eCost: number | null; wCost: number | null
  kind: 'bill' | 'est' | 'none'; days: number; last?: string
}
const total = (c: Cell) => (c.eCost === null && c.wCost === null ? null : (c.eCost ?? 0) + (c.wCost ?? 0))

function cellOf(branch: string, ym: string, bills: UtilityMonth[], meters: Meter[]): Cell {
  const r = monthRange(ym)
  const bill = bills.find((b) => b.branch_id === branch && b.month === ym)
  if (bill && ((bill.electric_cost ?? 0) > 0 || (bill.water_cost ?? 0) > 0)) {
    return { kwh: bill.kwh, m3: bill.m3, eCost: bill.electric_cost, wCost: bill.water_cost, kind: 'bill', days: r.days }
  }
  // Chưa chốt tiền: lượng dùng theo chỉ số; tháng đang chạy thì ước cả tháng theo bình quân/ngày
  const ms = meters.filter((m) => m.branch_id === branch && m.read_date <= r.to)
  const use = (k: 'electric' | 'water') => {
    const base = ms.filter((m) => m.read_date < r.from && m[k] !== null).slice(-1)
    const du = dailyUse([...base, ...ms.filter((m) => m.read_date >= r.from)].map((m) => ({ date: m.read_date, value: m[k] }))).filter((x) => x.date >= r.from)
    const used = du.reduce((s, x) => s + x.use, 0)
    const days = du.reduce((s, x) => s + x.days, 0)
    if (!days) return null
    return r.to >= today() ? (used / days) * r.days : used
  }
  const kwh = use('electric'); const m3 = use('water')
  const last = ms.filter((m) => m.read_date >= r.from).slice(-1)[0]?.read_date
  if (kwh === null && m3 === null) return { kwh: null, m3: null, eCost: null, wCost: null, kind: 'none', days: r.days }
  const prev = bills.filter((b) => b.branch_id === branch && b.month < ym).sort((a, b) => (a.month < b.month ? 1 : -1))
  const eb = prev.find((b) => (b.kwh ?? 0) > 0 && (b.electric_cost ?? 0) > 0)
  const wb = prev.find((b) => (b.m3 ?? 0) > 0 && (b.water_cost ?? 0) > 0)
  const ep = eb ? (eb.electric_cost as number) / (eb.kwh as number) : DEFAULT_KWH_PRICE
  const wp = wb ? (wb.water_cost as number) / (wb.m3 as number) : null
  return {
    kwh, m3, kind: 'est', days: r.days, last,
    eCost: kwh === null ? null : Math.round(kwh * ep),
    wCost: m3 === null || wp === null ? null : Math.round(m3 * wp),
  }
}

/** Điện nước → So sánh chi nhánh: chỉ Chủ, Quản lý, hoặc người được cấp quyền store.utility_compare. */
export default function UtilityCompare() {
  const { branches: all } = useAuth()
  const [ym, setYm] = useState(thisMonth())
  const first = shiftMonth(ym, -(MONTHS - 1))
  const data = useAsync(async () => {
    const [bills, meters] = await Promise.all([listUtilityMonths(''), listMeters('', addDays(monthRange(first).from, -40), monthRange(ym).to)])
    return { bills, meters: [...meters].sort((a, b) => (a.read_date < b.read_date ? -1 : 1)) }
  }, [ym])

  const months = useMemo(() => Array.from({ length: MONTHS }, (_, i) => shiftMonth(ym, -i)), [ym])
  const view = useMemo(() => {
    if (!data.data) return null
    const { bills, meters } = data.data
    // Chi nhánh có số điện nước trong 6 tháng đang xem (chi nhánh đã đóng không có số thì không hiện)
    const ids = new Set([...bills.filter((b) => b.month >= first && b.month <= ym).map((b) => b.branch_id), ...meters.map((m) => m.branch_id)])
    const brs = all.filter(isStore).filter((b) => ids.has(b.id)).map((b) => ({ id: b.id, name: shortName(b.name) }))
    const grid = new Map(brs.map((b) => [b.id, new Map(months.map((m) => [m, cellOf(b.id, m, bills, meters)]))]))
    return { brs, grid }
  }, [data.data, all, months, first, ym])

  const head = (
    <div className="row" style={{ justifyContent: 'space-between' }}>
      <MonthNav value={ym} onChange={setYm} />
    </div>
  )
  if (data.loading) return <div className="stack">{head}<Loading /></div>
  if (data.error) return <div className="stack">{head}<ErrorBox error={data.error} retry={data.reload} /></div>
  if (!view || view.brs.length === 0) return <div className="stack">{head}<Empty title="Chưa có số điện nước" hint="Các chi nhánh nhập chỉ số hoặc chốt tiền tháng ở tab Điện nước." /></div>

  const { brs, grid } = view
  const cur = brs.map((b) => grid.get(b.id)!.get(ym)!)
  const two = brs.length === 2
  type Row = { label: string; unit?: string; get: (c: Cell) => number | null; fmt: (n: number) => string; strong?: boolean }
  const price = (cost: number | null, q: number | null) => (cost !== null && q ? cost / q : null)
  const rows: Row[] = [
    { label: 'Điện', unit: 'kWh', get: (c) => c.kwh, fmt: (n) => nf.format(n) },
    { label: 'Tiền điện', get: (c) => c.eCost, fmt: money },
    { label: 'Đơn giá điện', unit: 'gồm VAT', get: (c) => price(c.eCost, c.kwh), fmt: money },
    { label: 'Nước', unit: 'm³', get: (c) => c.m3, fmt: (n) => nf1.format(n) },
    { label: 'Tiền nước', get: (c) => c.wCost, fmt: money },
    { label: 'Đơn giá nước', unit: 'gồm VAT, phí', get: (c) => price(c.wCost, c.m3), fmt: money },
    { label: 'Tổng tiền', get: total, fmt: money, strong: true },
    { label: 'Bình quân mỗi ngày', get: (c) => { const t = total(c); return t === null ? null : t / c.days }, fmt: money },
  ]
  const tag = (c: Cell) => (c.kind === 'bill' ? 'Đã chốt tiền' : c.kind === 'est' ? (monthRange(ym).to >= today() ? `Ước cả tháng${c.last ? `, số đến ${vnDate(c.last).slice(0, 5)}` : ''}` : 'Theo chỉ số, chưa chốt') : 'Chưa có số')
  const diff = (r: Row) => {
    const a = r.get(cur[0]); const b = r.get(cur[1])
    if (a === null || b === null) return null
    return { d: b - a, p: a ? (b - a) / a : null }
  }

  return (
    <div className="stack">
      {head}
      <div className="mem-card">
        <div className="section-title">{monthLabel(ym)}</div>
        <div className="table-wrap"><table className="tbl keep uc-tbl">
          <thead>
            <tr>
              <th />
              {brs.map((b, i) => <th key={b.id}>{b.name}<small className={`uc-tag ${cur[i].kind}`}>{tag(cur[i])}</small></th>)}
              {two && <th>{brs[1].name} so {brs[0].name}</th>}
            </tr>
          </thead>
          <tbody>{rows.map((r) => {
            const x = two ? diff(r) : null
            return (
              <tr key={r.label} className={r.strong ? 'uc-strong' : undefined}>
                <td className="uc-label">{r.label}{r.unit && <small>{r.unit}</small>}</td>
                {cur.map((c, i) => { const v = r.get(c); return <td key={brs[i].id} className="num">{v === null ? '—' : r.fmt(v)}</td> })}
                {two && (
                  <td className="num">{x === null ? '—' : (
                    <span className={`uc-diff${Math.abs(x.d) < 0.5 ? '' : x.d > 0 ? ' up' : ' dn'}`}>
                      {x.d > 0 ? '+' : ''}{r.fmt(x.d)}{x.p !== null && <small>{x.p > 0 ? '+' : ''}{Math.round(x.p * 100)}%</small>}
                    </span>
                  )}</td>
                )}
              </tr>
            )
          })}</tbody>
        </table></div>
      </div>

      <div className="mem-card">
        <div className="section-title">{MONTHS} tháng gần nhất</div>
        <div className="table-wrap"><table className="tbl keep uc-tbl uc-trend">
          <thead>
            <tr><th rowSpan={2}>Tháng</th>{brs.map((b) => <th key={b.id} colSpan={3} className="uc-g">{b.name}</th>)}</tr>
            <tr>{brs.map((b) => <Fragment key={b.id}><th className="uc-g">kWh</th><th>m³</th><th>Tổng tiền</th></Fragment>)}</tr>
          </thead>
          <tbody>{months.map((m) => (
            <tr key={m}>
              <td className="uc-month">{monthLabel(m).replace('Tháng ', '')}</td>
              {brs.map((b) => {
                const c = grid.get(b.id)!.get(m)!
                const t = total(c)
                return (
                  <Fragment key={b.id}>
                    <td className="num uc-g">{c.kwh === null ? '—' : nf.format(c.kwh)}</td>
                    <td className="num">{c.m3 === null ? '—' : nf1.format(c.m3)}</td>
                    <td className="num">{t === null ? '—' : <>{money(t)}{c.kind === 'est' && <small className="uc-est">ước</small>}</>}</td>
                  </Fragment>
                )
              })}
            </tr>
          ))}</tbody>
        </table></div>
        <p className="mem-caption" style={{ marginTop: 8 }}>Tháng chưa chốt tiền: ước theo chỉ số và đơn giá tháng chốt gần nhất.</p>
      </div>
    </div>
  )
}
