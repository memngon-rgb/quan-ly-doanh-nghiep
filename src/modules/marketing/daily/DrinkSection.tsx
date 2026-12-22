import { useState } from 'react'
import { num, pct, short } from '../../../core/format'
import { C_CUR, C_PREV, GroupBars, Legend, type BarGroup } from './charts'
import { ddmm, toneColor, weekdayShort } from './Launches'
import type { DrinkPoint, DrinkReport } from './drinks'
import type { Period } from './types'

const f1 = (v: number | null) => (v == null ? '—' : v.toLocaleString('vi-VN', { maximumFractionDigits: 1 }))
const sd = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}`)

/** Bán kèm nước: ly nước / 100 đơn bán lẻ theo ngày, tuần, kênh. */
export default function DrinkSection({ d, period }: { d: DrinkReport; period: Period }) {
  const [tab, setTab] = useState<'daily' | 'weekly'>(period.mode === 'day' ? 'daily' : 'weekly')
  if (!d.hasData) {
    return (
      <div className="mem-card stack" style={{ gap: 6 }}>
        <div className="section-title">Bán kèm nước</div>
        <div className="mem-caption">Chưa có số món của kỳ này (số món từ D5 thường về trễ 1 ngày).</div>
      </div>
    )
  }
  const pts = tab === 'daily' ? d.daily : d.weekly
  const vals = pts.filter((p) => p.per100 != null).map((p) => p.per100 as number)
  const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null
  const groups: BarGroup[] = pts.map((p: DrinkPoint) => ({
    key: p.key,
    label: tab === 'daily' ? weekdayShort(p.key) : p.label,
    sub: tab === 'daily' ? p.label : undefined,
    hl: tab === 'daily' ? p.key === d.to : p.from <= d.to && d.to <= addWeek(p.from),
    bars: [{ v: p.per100, color: (tab === 'daily' ? p.key === d.to : d.to <= addWeek(p.from) && p.from <= d.to) ? C_CUR : C_PREV }],
    tick: avg,
    top: p.per100 == null ? undefined : f1(p.per100),
    info: p.per100 == null ? <><b>{tab === 'daily' ? `${weekdayShort(p.key)} ${p.label}` : `Tuần ${p.label}`}</b>: <span className="m">chưa có số</span></>
      : <><b>{tab === 'daily' ? `${weekdayShort(p.key)} ${p.label}` : `Tuần ${p.label}`}</b>: {f1(p.per100)} ly/100 đơn
        <span className="m"> · {num(p.cups)} ly / {num(p.orders)} đơn · TB/đơn {p.aov == null ? '—' : short(p.aov)}{tab === 'weekly' && p.days < 7 ? ` · ${p.days} ngày` : ''}</span></>,
  }))
  return (
    <div className="mem-card stack" style={{ gap: 8 }}>
      <div className="rp-ch-head">
        <div className="row" style={{ gap: 10 }}>
          <div className="section-title" title="Số ly nước (gồm combo có nước) trên 100 đơn bán lẻ. Dữ liệu món là tổng theo ngày nên đây là ly/100 đơn, không phải % hoá đơn có nước: một đơn mua 2 ly tính 2.">
            Bán kèm nước <span className="mem-caption" style={{ fontWeight: 500 }}>· ly nước / 100 đơn bán lẻ · {ddmm(d.from)}–{ddmm(d.to)}</span>
          </div>
          <div className="seg rp-seg-sm" role="tablist" aria-label="Theo ngày hoặc tuần">
            <button role="tab" aria-selected={tab === 'daily'} className={tab === 'daily' ? 'on' : ''} onClick={() => setTab('daily')}>28 ngày</button>
            <button role="tab" aria-selected={tab === 'weekly'} className={tab === 'weekly' ? 'on' : ''} onClick={() => setTab('weekly')}>12 tuần</button>
          </div>
        </div>
        <Legend items={[{ label: tab === 'daily' ? 'Ngày đang xem' : 'Tuần đang xem', color: C_CUR }, { label: 'Khác', color: C_PREV }, { label: `TB ${tab === 'daily' ? '28 ngày' : 'các tuần'}`, color: C_CUR, kind: 'tick' }]} />
      </div>
      <div className="kpi-strip">
        <div><div className="rp-lbl">Ly nước / 100 đơn</div><div className="mem-kpi">{f1(d.per100)}</div>
          <div className="rp-d">{d.delta == null ? <span className="m">— so {period.prevLabel}</span> : <><b style={{ color: toneColor(d.delta) }}>{sd(d.delta)} ly</b> <span className="m">so {period.prevLabel} ({f1(d.prevPer100)})</span></>}</div></div>
        <div><div className="rp-lbl">Số ly nước</div><div className="mem-kpi">{num(d.cups)}</div><div className="rp-d"><span className="m">{num(d.orders)} đơn · {d.days} ngày</span></div></div>
        <div><div className="rp-lbl">Doanh thu nước</div><div className="mem-kpi">{short(d.revenue)}</div><div className="rp-d"><span className="m">{d.revenueShare == null ? '—' : pct(Math.round(d.revenueShare * 1000) / 1000)} doanh thu món</span></div></div>
        <div><div className="rp-lbl">TB/đơn bán lẻ</div><div className="mem-kpi">{d.aov == null ? '—' : short(d.aov)}</div><div className="rp-d"><span className="m">cùng kỳ</span></div></div>
      </div>
      <GroupBars groups={groups} height={200} fmt={(n) => f1(n)} ariaLabel="Ly nước trên 100 đơn bán lẻ" />
      <div className={d.items.length ? 'mem-grid-2' : ''} style={{ gap: 12 }}>
        <div className="table-wrap"><table className="tbl keep">
          <thead><tr><th>Kênh</th><th className="num">Đơn</th><th className="num">Ly</th><th className="num">Ly/100 đơn</th><th className="num" title={`So với ${period.prevLabel}`}>vs kỳ trước</th></tr></thead>
          <tbody>{d.channels.map((c) => (
            <tr key={c.key}>
              <td><b>{c.label}</b></td><td className="num">{num(c.orders)}</td><td className="num">{num(c.cups)}</td>
              <td className="num"><b>{f1(c.per100)}</b></td>
              <td className="num" style={{ color: toneColor(c.delta), fontWeight: 700 }} title={`${period.prevLabel}: ${f1(c.prevPer100)}`}>{sd(c.delta)}</td>
            </tr>
          ))}</tbody>
        </table></div>
        {d.items.length > 0 && (
          <div className="table-wrap"><table className="tbl keep">
            <thead><tr><th>Món nước</th><th className="num">Ly</th><th className="num">Tỉ trọng</th><th className="num">Doanh thu</th></tr></thead>
            <tbody>{d.items.slice(0, 8).map((x) => (
              <tr key={x.code}><td>{x.name}</td><td className="num">{num(x.cups)}</td><td className="num">{pct(Math.round(x.share * 1000) / 1000)}</td><td className="num">{short(x.revenue)}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </div>
  )
}

/** Ngày cuối của tuần bắt đầu từ `from` (thứ Hai + 6). */
function addWeek(from: string): string {
  const [y, m, dd] = from.split('-').map(Number)
  const t = new Date(y, m - 1, dd + 6)
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
}
