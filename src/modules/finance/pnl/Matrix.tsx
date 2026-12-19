import { Fragment, useState } from 'react'
import { num, pct } from '../../../core/format'
import { ROWS, STORES, UNITS, UNIT_LABEL, childrenOf, total, val, type Row, type Unit, type Values } from './template'

const isRev = (id: string) => id === 'gross' || id === 'ded' || id.startsWith('gross.') || id.startsWith('ded.')
/** Mẫu số %: khối doanh thu chia doanh thu gross; các dòng khác chia doanh thu gồm thuế (sau giảm giá, hoa hồng) */
function share(v: Values, id: string, u: Unit | 'ALL'): string {
  const get = (k: string) => (u === 'ALL' ? total(v, k) : val(v, k, u))
  const den = isRev(id) ? get('gross') : get('net')
  if (!den || !Math.round(get(id))) return ''
  return pct(get(id) / den)
}
/** Bếp tổng, văn phòng không có doanh thu: bỏ cột % */
const hasPct = (c: Unit | 'ALL') => c === 'ALL' || STORES.includes(c)
export const fmt = (n: number) => (Math.round(n) === 0 ? '—' : num(n))
export const tone = (n: number) => (Math.round(n) < 0 ? 'neg' : '')

/** Bảng P&L ma trận như form T11: dòng hạng mục × đơn vị (tiền + %) */
export function Matrix({ v, hideZero, units = UNITS }: { v: Values; hideZero?: boolean; units?: Unit[] }) {
  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const hasKids = (r: Row) => r.kind === 'group' && childrenOf(r.id).length > 0
  const visible = ROWS.filter((r) => {
    if (r.kind === 'section') return true
    if (r.group && !open.has(r.group)) return false
    if (r.group?.startsWith('net')) return false
    if (hideZero && (r.kind === 'item' || r.kind === 'info') && UNITS.every((u) => !Math.round(val(v, r.id, u)))) return false
    return true
  })
  const cols: (Unit | 'ALL')[] = ['ALL', ...units]
  return (
    <div className="table-wrap pnl-wrap">
      <table className="tbl keep hc pnl-mx">
        <thead>
          <tr>
            <th className="pnl-name">Hạng mục</th>
            {cols.map((c) => <th key={c} colSpan={hasPct(c) ? 2 : 1}>{c === 'ALL' ? 'Toàn công ty' : UNIT_LABEL[c]}</th>)}
          </tr>
        </thead>
        <tbody>
          {visible.map((r) => {
            const cls = `pnl-${r.kind}${r.group ? ' pnl-child' : ''}`
            if (r.kind === 'section' && !['S2', 'S3', 'S4', 'S6', 'S7'].includes(r.id))
              return <tr key={r.id} className="pnl-section"><td className="pnl-name">{r.label}</td><td colSpan={cols.reduce((n, c) => n + (hasPct(c) ? 2 : 1), 0)} /></tr>
            return (
              <tr key={r.id} className={cls}>
                <td className="pnl-name">
                  {hasKids(r)
                    ? <button className="pnl-toggle" onClick={() => toggle(r.id)} aria-expanded={open.has(r.id)}>{open.has(r.id) ? '▾' : '▸'} {r.label}</button>
                    : r.label}
                </td>
                {cols.map((c) => {
                  const n = c === 'ALL' ? total(v, r.id) : val(v, r.id, c)
                  return (
                    <Fragment key={c}>
                      <td className={`num ${tone(n)}`}>{fmt(n)}</td>
                      {hasPct(c) && <td className="num pnl-pct">{r.kind === 'info' ? '' : share(v, r.id, c)}</td>}
                    </Fragment>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** Bảng so sánh một đơn vị: T11 | Thực tế đến ngày chốt | Dự báo còn lại | Cả tháng | Chênh lệch */
export function Compare({ base, mtd, rest, month, unit, cutoffLabel }: { base: Values | null; mtd: Values; rest: Values; month: Values; unit: Unit | 'ALL'; cutoffLabel: string }) {
  const get = (v: Values | null, id: string) => (!v ? 0 : unit === 'ALL' ? total(v, id) : val(v, id, unit))
  const rows = ROWS.filter((r) => r.kind === 'section' || r.kind === 'group' || r.kind === 'result' || (r.kind === 'item' && (!r.group || ['gross', 'ded', 'tra_no'].includes(r.group))))
    .filter((r) => !(r.group && !Math.round(get(month, r.id)) && !Math.round(get(base, r.id))))
  return (
    <div className="table-wrap pnl-wrap">
      <table className="tbl keep hc pnl-mx">
        <thead>
          <tr>
            <th className="pnl-name">Hạng mục</th>
            <th>Thực tế T trước</th>
            <th>Thực tế {cutoffLabel}</th>
            <th>Dự báo còn lại</th>
            <th>Dự báo cả tháng</th>
            <th>% DT</th>
            <th>Chênh lệch</th>
            <th>%</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            if (r.kind === 'section' && !['S2', 'S3', 'S4', 'S6', 'S7'].includes(r.id))
              return <tr key={r.id} className="pnl-section"><td className="pnl-name">{r.label}</td><td colSpan={7} /></tr>
            const b = get(base, r.id), m = get(mtd, r.id), re = get(rest, r.id), f = get(month, r.id)
            const diff = f - b
            const den = isRev(r.id) ? get(month, 'gross') : get(month, 'net')
            return (
              <tr key={r.id} className={`pnl-${r.kind}${r.group ? ' pnl-child' : ''}`}>
                <td className="pnl-name">{r.label}</td>
                <td className={`num ${tone(b)}`}>{base ? fmt(b) : '—'}</td>
                <td className={`num ${tone(m)}`}>{fmt(m)}</td>
                <td className={`num pnl-fc ${tone(re)}`}>{fmt(re)}</td>
                <td className={`num ${tone(f)}`}><b>{fmt(f)}</b></td>
                <td className="num pnl-pct">{den ? pct(f / den) : '—'}</td>
                <td className={`num ${Math.round(diff) < 0 ? 'neg' : ''}`}>{base ? (diff > 0 ? '+' : '') + fmt(diff) : '—'}</td>
                <td className="num pnl-pct">{base && b > 0 ? pct(diff / Math.abs(b)) : '—'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
