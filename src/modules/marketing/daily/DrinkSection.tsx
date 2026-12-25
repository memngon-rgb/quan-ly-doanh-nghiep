import { useState } from 'react'
import { num } from '../../../core/format'
import { C_CUR, C_PREV, GroupBars, type BarGroup } from './charts'
import { ddmm, toneColor, weekdayShort } from './Launches'
import type { DrinkPoint, DrinkReport } from './drinks'
import type { Period } from './types'

/** ly/100 đơn → "41%" (số ly nước ÷ số đơn) */
const rate = (v: number | null) => (v == null ? '—' : `${v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`)
/** chênh lệch điểm %: "+1,2 điểm" */
const r1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10 || 0)
const pts = (v: number | null, unit = ' điểm') => {
  const x = r1(v)
  return x == null ? '—' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}${unit}`
}
/** màu theo số đã làm tròn: 0,0 điểm không tô màu */
const tone = (v: number | null) => toneColor(r1(v))
const wk = (p: { from: string; to: string }) => (p.from === p.to ? ddmm(p.from) : `${ddmm(p.from)}–${ddmm(p.to)}`)
const HOW = 'Tỉ lệ kèm nước = số ly nước bán ra ÷ số đơn bán lẻ (gồm combo có nước). Một đơn mua 2 ly tính 2 ly, nên đây là ước tính gần đúng % đơn có nước.'

type Tab = 'monthly' | 'weekly' | 'daily'
const TABS: [Tab, string][] = [['monthly', 'Theo tháng'], ['weekly', 'Theo tuần'], ['daily', 'Theo ngày']]

/** Bán kèm nước: tỉ lệ kèm nước (ly nước ÷ đơn bán lẻ), theo tuần / ngày và theo kênh. */
export default function DrinkSection({ d, period }: { d: DrinkReport; period: Period }) {
  const [tab, setTab] = useState<Tab>(period.mode === 'month' ? 'monthly' : 'weekly')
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
  const series: (DrinkPoint & { change?: number | null; cmpLabel?: string })[] = tab === 'daily' ? d.daily : tab === 'weekly' ? weeks : d.monthly
  const name = (p: DrinkPoint & { cmpLabel?: string }) => (tab === 'daily' ? `${weekdayShort(p.key)} ${p.label}` : tab === 'weekly' ? `Tuần ${wk(p)}` : `Tháng ${+p.key.slice(5, 7)}${p.cmpLabel?.includes('–') ? ` (đến ${ddmm(p.to)})` : ''}`)
  const groups: BarGroup[] = series.map((p) => ({
    key: p.key,
    label: tab === 'daily' ? weekdayShort(p.key) : tab === 'weekly' ? ddmm(p.from) : p.label,
    sub: tab === 'daily' ? p.label : undefined,
    hl: isCur(p),
    showTop: tab !== 'daily',
    bars: [{ v: p.per100, color: isCur(p) ? C_CUR : C_PREV }],
    top: p.per100 == null ? undefined : `${Math.round(p.per100)}%`,
    info: p.per100 == null ? <><b>{name(p)}</b>: <span className="m">chưa có số</span></>
      : <><b>{name(p)}</b>: kèm nước <b>{rate(p.per100)}</b>
        {p.change != null && <b style={{ color: tone(p.change) }}> {pts(p.change)}</b>}
        {p.change != null && p.cmpLabel && <span className="m"> so {p.cmpLabel}</span>}
        <span className="m"> · {num(p.cups)} ly / {num(p.orders)} đơn</span></>,
  }))
  const lastWeeks = weeks.filter((w) => w.per100 != null).slice(-6).reverse()

  return (
    <div className="mem-card stack" style={{ gap: 10 }}>
      <div className="rp-ch-head">
        <div className="section-title" title={HOW}>
          Bán kèm nước <span className="mem-caption" style={{ fontWeight: 500 }}>· {wk(d)}</span>
        </div>
        <div className="seg rp-seg-sm" role="tablist" aria-label="Theo tháng, tuần hoặc ngày">
          {TABS.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>
      </div>

      <div className="kpi-strip">
        <div title={HOW}>
          <div className="rp-lbl">Tỉ lệ kèm nước</div>
          <div className="mem-kpi">{rate(d.per100)}</div>
          <div className="rp-d">{d.delta == null ? <span className="m">— so {period.prevLabel}</span>
            : <><b style={{ color: tone(d.delta) }}>{pts(d.delta)}</b> <span className="m">so {period.prevLabel} ({rate(d.prevPer100)})</span></>}</div>
        </div>
        <div>
          <div className="rp-lbl">Tổng</div>
          <div className="mem-kpi">{num(d.cups)} <span style={{ fontSize: 14, fontWeight: 600 }}>ly</span></div>
          <div className="rp-d"><span className="m">trên {num(d.orders)} đơn{d.days > 1 ? ` · ${d.days} ngày` : ''}</span></div>
        </div>
      </div>

      <GroupBars groups={groups} height={170} fmt={(n) => `${Math.round(n)}%`} ariaLabel="Tỉ lệ kèm nước" />

      <div className="mem-grid-2" style={{ gap: 12 }}>
        {tab === 'monthly' ? (
          <div className="table-wrap"><table className="tbl keep">
            <caption className="mem-caption" style={{ textAlign: 'left', paddingBottom: 4 }}>Từng tháng · tháng chưa hết so cùng số ngày tháng trước</caption>
            <thead><tr><th>Tháng</th><th className="num">Kèm nước</th><th className="num">So tháng trước</th></tr></thead>
            <tbody>{d.monthly.filter((m) => m.per100 != null).slice().reverse().map((m) => (
              <tr key={m.key} title={`${num(m.cups)} ly / ${num(m.orders)} đơn · ${m.days} ngày có số`}>
                <td>{m.label}/{m.key.slice(0, 4)}{m.cmpLabel.includes('–') && <span className="mem-caption"> · đến {ddmm(m.to)}</span>}</td>
                <td className="num"><b>{rate(m.per100)}</b></td>
                <td className="num" style={{ color: tone(m.change), fontWeight: 700 }}>{pts(m.change)}{m.change != null && m.cmpLabel.includes('–') && <div className="mem-caption" style={{ fontWeight: 500 }}>so {m.cmpLabel}</div>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : (
          <div className="table-wrap"><table className="tbl keep">
            <caption className="mem-caption" style={{ textAlign: 'left', paddingBottom: 4 }}>Từng tuần</caption>
            <thead><tr><th>Tuần</th><th className="num">Kèm nước</th><th className="num">So tuần trước</th></tr></thead>
            <tbody>{lastWeeks.map((w) => (
              <tr key={w.key} title={`${num(w.cups)} ly / ${num(w.orders)} đơn${w.days < 7 ? ` · mới có ${w.days} ngày` : ''}`}>
                <td>{wk(w)}{w.days < 7 && <span className="mem-caption"> · {w.days} ngày</span>}</td>
                <td className="num"><b>{rate(w.per100)}</b></td>
                <td className="num" style={{ color: tone(w.change), fontWeight: 700 }}>{pts(w.change)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <div className="table-wrap"><table className="tbl keep">
          <caption className="mem-caption" style={{ textAlign: 'left', paddingBottom: 4 }}>Theo kênh bán</caption>
          <thead><tr><th>Kênh</th><th className="num">Kèm nước</th><th className="num" title={`So với ${period.prevLabel}`}>So kỳ trước</th></tr></thead>
          <tbody>{d.channels.map((c) => (
            <tr key={c.key} title={`${num(c.cups)} ly / ${num(c.orders)} đơn · ${period.prevLabel}: ${rate(c.prevPer100)}`}>
              <td><b>{c.label}</b> <span className="mem-caption">{num(c.orders)} đơn</span></td>
              <td className="num"><b>{rate(c.per100)}</b></td>
              <td className="num" style={{ color: tone(c.delta), fontWeight: 700 }}>{pts(c.delta)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </div>
      <div className="mem-caption">Kèm nước = số ly nước ÷ số đơn bán lẻ (ước tính gần đúng % đơn có nước).</div>
    </div>
  )
}
