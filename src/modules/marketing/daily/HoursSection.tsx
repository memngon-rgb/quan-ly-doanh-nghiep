import { useState } from 'react'
import { num, pct, short } from '../../../core/format'
import { C_CUR, C_PREV, GroupBars, Legend, type BarGroup } from './charts'
import { signedPct, toneColor } from './Launches'
import type { HourReport, Period } from './types'

const DOW = ['', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']

/** Giờ bán: cột theo giờ (kỳ này vs kỳ trước, TB mỗi ngày) + bản đồ nhiệt thứ × giờ + khung giờ. */
export default function HoursSection({ h, period }: { h: HourReport; period: Period }) {
  if (!h.hasData) {
    return (
      <div className="mem-card stack" style={{ gap: 6 }}>
        <div className="section-title">Giờ bán</div>
        <div className="mem-caption" style={{ fontSize: 12.5 }}>Chưa có dữ liệu theo giờ. Cần chạy migration 0046_hourly_sales.sql và cập nhật script Google (MEM_WEB_SYNC) để ghi giờ hoá đơn từ file D5.</div>
      </div>
    )
  }
  const peakSet = new Map(h.peaks.map((p) => [p.hour, p]))
  const groups: BarGroup[] = h.points.map((p) => {
    const pk = peakSet.get(p.hour)
    return {
      key: String(p.hour), label: `${p.hour}h`,
      bars: [{ v: p.cur, color: C_CUR }, { v: p.prev, color: C_PREV }],
      top: pk ? pct(pk.share) : short(p.cur), showTop: !!pk,
      info: (
        <><b>{p.hour}h–{p.hour + 1}h</b>: {short(p.cur)}/ngày ({pct(p.share)}) · {num(p.curOrders)} đơn/ngày
          {p.prev != null && <span className="m"> · {period.prevLabel} {short(p.prev)}{p.prev ? <b style={{ color: toneColor(p.cur - p.prev) }}> {signedPct((p.cur - p.prev) / p.prev)}</b> : null}</span>}</>
      ),
    }
  })
  return (
    <div className="mem-card stack" style={{ gap: 8 }}>
      <div className="rp-ch-head">
        <div className="section-title">Giờ bán <span className="mem-caption" style={{ fontWeight: 500 }}>· TB mỗi ngày, {h.days} ngày có số</span></div>
        <div className="rp-slots">
          {h.slots.map((s) => (
            <span key={s.key} className="rp-slot" title={`${s.label}: ${short(s.cur)}/ngày${s.prev != null ? ` · ${period.prevLabel} ${short(s.prev)}/ngày` : ''}`}>
              {s.label} <b>{short(s.cur)}</b>{s.pct != null && <b style={{ color: toneColor(s.pct) }}> {s.pct >= 0 ? '▲' : '▼'}{pct(Math.abs(s.pct))}</b>}
            </span>
          ))}
        </div>
      </div>
      <div className="rp-hours">
        <div className="stack" style={{ gap: 4 }}>
          <Legend items={[{ label: period.label, color: C_CUR }, { label: period.prevLabel, color: C_PREV }]} />
          <GroupBars groups={groups} height={220} ariaLabel="Doanh thu bán lẻ trung bình mỗi ngày theo giờ" emptyInfo={<span className="m">Trỏ vào cột để xem số</span>} />
        </div>
        <Heat h={h} />
      </div>
    </div>
  )
}

function Heat({ h }: { h: HourReport }) {
  const [hover, setHover] = useState<{ dow: number; hour: number; avg: number } | null>(null)
  const hours: number[] = []
  for (let x = h.firstHour; x <= h.lastHour; x++) hours.push(x)
  const cell = new Map(h.heat.map((c) => [`${c.dow}|${c.hour}`, c.avg]))
  const max = h.heatMax || 1
  return (
    <div className="stack" style={{ gap: 4, minWidth: 0 }}>
      <div className="rp-info">{hover ? <><b>{DOW[hover.dow]} {hover.hour}h</b>: TB {short(hover.avg)} <span className="m">(28 ngày gần nhất)</span></> : <span className="m">Thứ × giờ, TB 28 ngày · đậm = bán nhiều</span>}</div>
      <div className="rp-heat" style={{ gridTemplateColumns: `24px repeat(${hours.length}, minmax(0,1fr))` }} onMouseLeave={() => setHover(null)}>
        <span />
        {hours.map((x) => <span key={x} className="h">{hours.length > 12 && x % 2 ? '' : x}</span>)}
        {[1, 2, 3, 4, 5, 6, 7].map((d) => (
          <Row key={d} d={d} hours={hours} cell={cell} max={max} onHover={setHover} />
        ))}
      </div>
    </div>
  )
}

function Row({ d, hours, cell, max, onHover }: { d: number; hours: number[]; cell: Map<string, number>; max: number; onHover: (c: { dow: number; hour: number; avg: number }) => void }) {
  return (
    <>
      <span className="r">{DOW[d]}</span>
      {hours.map((x) => {
        const v = cell.get(`${d}|${x}`) ?? 0
        const a = v > 0 ? 0.08 + 0.92 * Math.min(1, v / max) : 0
        return (
          <span key={x} className="c" title={`${DOW[d]} ${x}h: ${short(v)}`} onMouseEnter={() => onHover({ dow: d, hour: x, avg: v })}
            style={{ background: v > 0 ? `rgba(18,102,78,${a.toFixed(2)})` : '#f3f5f2' }} />
        )
      })}
    </>
  )
}
