import { useState } from 'react'
import { num } from '../../../core/format'
import { C_CUR, C_PREV, GroupBars, type BarGroup } from './charts'
import { ddmm, toneColor, weekdayShort } from './Launches'
import type { DrinkPoint, DrinkReport } from './drinks'
import type { Period } from './types'

/** ly/100 đơn → "41%" (số ly nước ÷ số đơn) */
const rate = (v: number | null) => (v == null ? '—' : `${v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`)
/** chênh lệch điểm %: "+1,2 điểm" */
const pts = (v: number | null, unit = ' điểm') =>
  v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}${unit}`
const wk = (p: { from: string; to: string }) => (p.from === p.to ? ddmm(p.from) : `${ddmm(p.from)}–${ddmm(p.to)}`)
const HOW = 'Tỉ lệ kèm nước = số ly nước bán ra ÷ số đơn bán lẻ (gồm combo có nước). Một đơn mua 2 ly tính 2 ly, nên đây là ước tính gần đúng % đơn có nước.'

/** Bán kèm nước: tỉ lệ kèm nước (ly nước ÷ đơn bán lẻ), theo tuần / ngày và theo kênh. */
export default function DrinkSection({ d, period }: { d: DrinkReport; period: Period }) {
  const [tab, setTab] = useState<'weekly' | 'daily'>('weekly')
  if (!d.hasData) {
    return (
      <div className="mem-card stack" style={{ gap: 6 }}>
        <div className="section-title">Bán kèm nước</div>
        <div className="mem-caption">Chưa có số món của kỳ này (số món thường về trễ vài ngày).</div>
      </div>
    )
  }
  const weeks = d.weekly.map((p, i) => {
    const prev = i > 0 ? d.weekly[i - 1].per100 : null
    return { ...p, change: p.per100 != null && prev != null ? p.per100 - prev : null }
  })
  const isCur = (p: DrinkPoint) => (tab === 'daily' ? p.key === d.to : p.from <= d.to && d.to <= p.to)
  const series: (DrinkPoint & { change?: number | null })[] = tab === 'daily' ? d.daily : weeks
  const groups: BarGroup[] = series.map((p) => ({
    key: p.key,
    label: tab === 'daily' ? weekdayShort(p.key) : ddmm(p.from),
    sub: tab === 'daily' ? p.label : undefined,
    hl: isCur(p),
    showTop: tab === 'weekly',
    bars: [{ v: p.per100, color: isCur(p) ? C_CUR : C_PREV }],
    top: p.per100 == null ? undefined : `${Math.round(p.per100)}%`,
    info: p.per100 == null ? <><b>{tab === 'daily' ? `${weekdayShort(p.key)} ${p.label}` : `Tuần ${wk(p)}`}</b>: <span className="m">chưa có số</span></>
      : <><b>{tab === 'daily' ? `${weekdayShort(p.key)} ${p.label}` : `Tuần ${wk(p)}`}</b>: kèm nước <b>{rate(p.per100)}</b>
        {p.change != null && <b style={{ color: toneColor(p.change) }}> {pts(p.change)}</b>}
        <span className="m"> · {num(p.cups)} ly / {num(p.orders)} đơn</span></>,
  }))
  const lastWeeks = weeks.filter((w) => w.per100 != null).slice(-6).reverse()

  return (
    <div className="mem-card stack" style={{ gap: 10 }}>
      <div className="rp-ch-head">
        <div className="section-title" title={HOW}>
          Bán kèm nước <span className="mem-caption" style={{ fontWeight: 500 }}>· {wk(d)}</span>
        </div>
        <div className="seg rp-seg-sm" role="tablist" aria-label="Theo tuần hoặc ngày">
          <button role="tab" aria-selected={tab === 'weekly'} className={tab === 'weekly' ? 'on' : ''} onClick={() => setTab('weekly')}>Theo tuần</button>
          <button role="tab" aria-selected={tab === 'daily'} className={tab === 'daily' ? 'on' : ''} onClick={() => setTab('daily')}>Theo ngày</button>
        </div>
      </div>

      <div className="kpi-strip">
        <div title={HOW}>
          <div className="rp-lbl">Tỉ lệ kèm nước</div>
          <div className="mem-kpi">{rate(d.per100)}</div>
          <div className="rp-d">{d.delta == null ? <span className="m">— so {period.prevLabel}</span>
            : <><b style={{ color: toneColor(d.delta) }}>{pts(d.delta)}</b> <span className="m">so {period.prevLabel} ({rate(d.prevPer100)})</span></>}</div>
        </div>
        <div>
          <div className="rp-lbl">Tổng</div>
          <div className="mem-kpi">{num(d.cups)} <span style={{ fontSize: 14, fontWeight: 600 }}>ly</span></div>
          <div className="rp-d"><span className="m">trên {num(d.orders)} đơn{d.days > 1 ? ` · ${d.days} ngày` : ''}</span></div>
        </div>
      </div>

      <GroupBars groups={groups} height={170} fmt={(n) => `${Math.round(n)}%`} ariaLabel="Tỉ lệ kèm nước" />

      <div className="mem-grid-2" style={{ gap: 12 }}>
        <div className="table-wrap"><table className="tbl keep">
          <caption className="mem-caption" style={{ textAlign: 'left', paddingBottom: 4 }}>Từng tuần</caption>
          <thead><tr><th>Tuần</th><th className="num">Kèm nước</th><th className="num">So tuần trước</th></tr></thead>
          <tbody>{lastWeeks.map((w) => (
            <tr key={w.key} title={`${num(w.cups)} ly / ${num(w.orders)} đơn${w.days < 7 ? ` · mới có ${w.days} ngày` : ''}`}>
              <td>{wk(w)}{w.days < 7 && <span className="mem-caption"> · {w.days} ngày</span>}</td>
              <td className="num"><b>{rate(w.per100)}</b></td>
              <td className="num" style={{ color: toneColor(w.change), fontWeight: 700 }}>{pts(w.change)}</td>
            </tr>
          ))}</tbody>
        </table></div>
        <div className="table-wrap"><table className="tbl keep">
          <caption className="mem-caption" style={{ textAlign: 'left', paddingBottom: 4 }}>Theo kênh bán</caption>
          <thead><tr><th>Kênh</th><th className="num">Kèm nước</th><th className="num" title={`So với ${period.prevLabel}`}>So kỳ trước</th></tr></thead>
          <tbody>{d.channels.map((c) => (
            <tr key={c.key} title={`${num(c.cups)} ly / ${num(c.orders)} đơn · ${period.prevLabel}: ${rate(c.prevPer100)}`}>
              <td><b>{c.label}</b> <span className="mem-caption">{num(c.orders)} đơn</span></td>
              <td className="num"><b>{rate(c.per100)}</b></td>
              <td className="num" style={{ color: toneColor(c.delta), fontWeight: 700 }}>{pts(c.delta)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </div>
      <div className="mem-caption">Kèm nước = số ly nước ÷ số đơn bán lẻ (ước tính gần đúng % đơn có nước).</div>
    </div>
  )
}
