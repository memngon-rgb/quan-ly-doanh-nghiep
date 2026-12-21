import { useState } from 'react'
import { money, pct } from '../../../core/format'
import { MoneyInput } from '../../../core/ui'
import { fmt, tone } from './Matrix'
import { fixedOf, need, type Drivers, type Live, type Result } from './model'
import { STORES, UNIT_LABEL, UNITS, total, val, type Unit, type Values } from './template'

/**
 * DỰ TÍNH THÁNG — tập trung điểm hoà vốn.
 * Toàn công ty gánh cả bếp tổng và văn phòng; từng cửa hàng chỉ tính chi phí của chính cửa hàng đó.
 */
export function BreakEven({ res, live, drivers, base }: { res: Result; live: Live; drivers: Drivers; base: Values | null }) {
  const [target, setTarget] = useState(0)
  const nDays = res.days.length
  const scopes: (Unit | 'ALL')[] = ['ALL', ...STORES.filter((u) => !drivers.closed.includes(u))]
  const sum = (v: Values, id: string, s: Unit | 'ALL') => (s === 'ALL' ? total(v, id) : val(v, id, s))
  const fixedMonth = (s: Unit | 'ALL') => (s === 'ALL' ? UNITS : [s]).reduce((t, u) => t + fixedOf(res.month, u, live, drivers, base), 0)
  const avg = (s: Unit | 'ALL') => (s === 'ALL' ? STORES.reduce((t, u) => t + (drivers.closed.includes(u) ? 0 : res.avgNet[u] ?? 0), 0) : res.avgNet[s] ?? 0)

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: 'center' }}>
        <label className="mem-caption" htmlFor="pnl-target">Lãi mong muốn cả tháng (toàn công ty)</label>
        <div style={{ width: 180 }}><MoneyInput id="pnl-target" value={target} onChange={setTarget} /></div>
        <span className="mem-caption">0 = hoà vốn</span>
      </div>
      <div className="table-wrap">
        <table className="tbl keep hc pnl-be">
          <thead>
            <tr>
              <th />
              {scopes.map((s) => <th key={s}>{s === 'ALL' ? 'Toàn công ty' : UNIT_LABEL[s]}</th>)}
            </tr>
          </thead>
          <tbody>
            {(() => {
              const n = Object.fromEntries(scopes.map((s) => [s, need(res, live, drivers, base, s, s === 'ALL' ? target : 0)]))
              const line = (label: string, f: (s: Unit | 'ALL') => React.ReactNode, cls = '') => (
                <tr className={cls}><td className="nowrap">{label}</td>{scopes.map((s) => <td key={s} className="num">{f(s)}</td>)}</tr>
              )
              return (
                <>
                  {line('Định phí cả tháng', (s) => fmt(fixedMonth(s)))}
                  {line('Biên đóng góp', (s) => (n[s].margin > 0 ? pct(n[s].margin) : '—'))}
                  {line('Doanh thu hoà vốn cả tháng', (s) => <b>{n[s].monthRevenue == null ? '—' : fmt(n[s].monthRevenue)}</b>, 'pnl-be-key')}
                  {line('Bình quân mỗi ngày', (s) => (n[s].monthRevenue == null ? '—' : fmt(n[s].monthRevenue / nDays)))}
                  {line(`Đã bán đến ${res.cutoff.slice(8, 10)}/${res.cutoff.slice(5, 7)}`, (s) => fmt(sum(res.mtd, 'net', s)))}
                  {res.remaining.length > 0 && line(`Mỗi ngày còn lại cần bán (${res.remaining.length} ngày)`, (s) => (
                    <b>{n[s].perDay == null ? '—' : n[s].perDay === 0 ? 'Đã đủ' : fmt(n[s].perDay)}</b>
                  ), 'pnl-be-key')}
                  {res.remaining.length > 0 && line('Đang bán trung bình mỗi ngày', (s) => fmt(avg(s)))}
                  {res.remaining.length > 0 && line('Thiếu (−) / dư mỗi ngày', (s) => {
                    const d = n[s].perDay == null ? null : avg(s) - n[s].perDay!
                    return d == null ? '—' : <span className={tone(d)}>{fmt(d)}</span>
                  })}
                  {line('Lãi/lỗ cả tháng nếu giữ nhịp bán', (s) => <b className={tone(sum(res.month, 'lai_lo', s))}>{fmt(sum(res.month, 'lai_lo', s))}</b>, 'pnl-result')}
                </>
              )
            })()}
          </tbody>
        </table>
      </div>
      <div className="mem-caption">
        Doanh thu gồm thuế. Biên đóng góp = phần còn lại của mỗi đồng doanh thu sau giá vốn, vật tư, hoá phẩm và VAT. Hoà vốn = định phí ÷ biên.
        Toàn công ty gánh cả bếp tổng và văn phòng{target ? `, cộng lãi mong muốn ${money(target)}` : ''}; từng cửa hàng chỉ tính chi phí của cửa hàng đó.
      </div>
    </div>
  )
}
