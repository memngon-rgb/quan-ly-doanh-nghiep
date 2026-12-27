import { useState } from 'react'
import { num, pct, short } from '../../../core/format'
import { C_CUR, C_PREV, GroupBars, Legend, type BarGroup } from './charts'
import { hourSummary } from './hours'
import { ddmm, signedPct, signedShort, toneColor } from './Launches'
import type { HourReport, HourSplit, Period } from './types'

const DOW = ['', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']

/** Ngày có doanh thu nhưng chưa có số giờ. */
const missText = (ds: string[]) => `${ds.slice(0, 6).map(ddmm).join(', ')}${ds.length > 6 ? ` và ${ds.length - 6} ngày nữa` : ''}`

/** Giờ bán: cột theo giờ (kỳ này vs kỳ trước, TB mỗi ngày) + bản đồ nhiệt thứ × giờ + khung giờ + bảng chi tiết. */
export default function HoursSection({ h, period }: { h: HourReport; period: Period }) {
  if (!h.hasData) {
    return (
      <div className="mem-card stack" style={{ gap: 6 }}>
        <div className="section-title">Giờ bán</div>
        <div className="mem-caption" style={{ fontSize: 12.5 }}>{h.missingDays.length ? `Có doanh thu nhưng chưa có số theo giờ ngày ${missText(h.missingDays)}. Dán bản mới MEM_WEB_SYNC.gs vào Apps Script rồi chạy memWEB_chayLai cho ngày thiếu.` : 'Kỳ này không có doanh thu nào theo giờ.'}</div>
      </div>
    )
  }
  const s = hourSummary(h)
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
      {h.missingDays.length > 0 && <div className="mem-caption" style={{ color: '#9a6b14' }}>Chưa đủ số theo giờ ngày {missText(h.missingDays)}. Các số dưới đây chưa đại diện hết cả kỳ.</div>}
      {s.top.length > 0 && (
        <div style={{ fontSize: 13 }}>
          Cao điểm <b>{s.top.map((x) => `${x}h`).join(', ')}</b> chiếm <b>{pct(s.topShare)}</b> bán lẻ
          {s.low && <> · thấp nhất <b>{s.low.hour}h</b> ({short(s.low.cur)}/ngày)</>}
          {s.drop && <> · hụt nhiều nhất <b>{s.drop.hour}h</b> <b style={{ color: toneColor(s.drop.d) }}>{signedShort(s.drop.d)}</b></>}
          {s.rise && <> · tăng nhiều nhất <b>{s.rise.hour}h</b> <b style={{ color: toneColor(s.rise.d) }}>{signedShort(s.rise.d)}</b></>}
          {h.prevDays > 0 ? <span className="mem-caption"> so {period.prevLabel}{h.prevDays !== h.days ? ` (${h.prevDays} ngày có số)` : ''}</span> : <span className="mem-caption"> · chưa có số giờ của {period.prevLabel} để so</span>}
        </div>
      )}
      <div className="rp-hours">
        <div className="stack" style={{ gap: 4 }}>
          <Legend items={[{ label: period.label, color: C_CUR }, { label: period.prevLabel, color: C_PREV }]} />
          <GroupBars groups={groups} height={220} ariaLabel="Doanh thu bán lẻ trung bình mỗi ngày theo giờ" emptyInfo={<span className="m">Trỏ vào cột để xem số</span>} />
        </div>
        <Heat h={h} />
      </div>
      <Detail h={h} period={period} />
    </div>
  )
}

type DetailTab = 'hour' | 'channel' | 'branch'
/** Bảng chi tiết từng giờ: tổng hợp, theo kênh, theo chi nhánh. Mọi số là TB mỗi ngày có số. */
function Detail({ h, period }: { h: HourReport; period: Period }) {
  const [tab, setTab] = useState<DetailTab>('hour')
  const tabs: [DetailTab, string][] = [['hour', 'Từng giờ'], ['channel', 'Theo kênh']]
  if (h.branches.length > 1) tabs.push(['branch', 'Theo chi nhánh'])
  const t = tabs.some((x) => x[0] === tab) ? tab : 'hour'
  const peak = new Set(h.peaks.map((p) => p.hour))
  const chg = (a: number, b: number | null) => (b != null && b > 0 ? (a - b) / b : null)
  const cmp = (v: number | null) => <td className="num" style={{ color: toneColor(v), fontWeight: 700 }}>{v == null ? '—' : signedPct(v)}</td>
  const n1 = (v: number) => v.toLocaleString('vi-VN', { maximumFractionDigits: v < 10 ? 1 : 0 })
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row" style={{ gap: 10 }}>
        <div className="seg rp-seg-sm" role="tablist" aria-label="Chi tiết giờ bán">
          {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={t === k} className={t === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
        </div>
        <span className="mem-caption">Bán lẻ, thực nhận, TB mỗi ngày</span>
      </div>
      {t === 'hour' ? (
        <div className="table-wrap"><table className="tbl keep">
          <thead><tr>
            <th>Giờ</th><th className="num">Doanh thu</th><th className="num">Tỉ trọng</th><th className="num" title={`So với ${period.prevLabel}`}>vs kỳ trước</th>
            <th className="num">Đơn</th><th className="num" title={`Số đơn so với ${period.prevLabel}`}>Đơn vs kỳ trước</th><th className="num">TB/đơn</th>
          </tr></thead>
          <tbody>{h.points.map((p) => (
            <tr key={p.hour} title={p.prev == null ? undefined : `${period.prevLabel}: ${short(p.prev)}/ngày · ${n1(p.prevOrders ?? 0)} đơn/ngày`}>
              <td style={{ whiteSpace: 'nowrap' }}><b>{p.hour}h–{p.hour + 1}h</b>{peak.has(p.hour) && <span className="mem-tag mem-tag-success" style={{ marginLeft: 6 }}>Cao điểm</span>}</td>
              <td className="num">{short(p.cur)}</td>
              <td className="num">{pct(p.share)}</td>
              {cmp(chg(p.cur, p.prev))}
              <td className="num">{n1(p.curOrders)}</td>
              {cmp(chg(p.curOrders, p.prevOrders))}
              <td className="num">{p.aov == null ? '—' : short(p.aov)}</td>
            </tr>
          ))}</tbody>
          <tfoot><tr>
            <td><b>Cả ngày</b></td><td className="num"><b>{short(h.total.cur)}</b></td><td className="num">100%</td>{cmp(chg(h.total.cur, h.total.prev))}
            <td className="num"><b>{n1(h.total.orders)}</b></td>{cmp(chg(h.total.orders, h.total.prevOrders))}<td className="num">{h.total.aov == null ? '—' : short(h.total.aov)}</td>
          </tr></tfoot>
        </table></div>
      ) : <SplitTable h={h} rows={t === 'channel' ? h.channels : h.branches} />}
    </div>
  )
}

/** Giờ (dòng) × kênh hoặc chi nhánh (cột). Đậm nhạt tính trong từng cột để thấy cao điểm riêng của mỗi kênh. */
function SplitTable({ h, rows }: { h: HourReport; rows: HourSplit[] }) {
  if (!rows.length) return <div className="mem-caption">Không có doanh thu bán lẻ trong kỳ.</div>
  return (
    <div className="table-wrap"><table className="tbl keep">
      <thead><tr><th>Giờ</th>{rows.map((s) => <th key={s.key} className="num">{s.label.replace(/^.*?\bCN\s+/i, '')}</th>)}</tr></thead>
      <tbody>{h.points.map((p) => (
        <tr key={p.hour}>
          <td style={{ whiteSpace: 'nowrap' }}><b>{p.hour}h–{p.hour + 1}h</b></td>
          {rows.map((s) => {
            const v = s.byHour[p.hour]
            const max = s.peak == null ? 0 : s.byHour[s.peak]
            return <td key={s.key} className="num" title={s.total > 0 ? `${pct(v / s.total)} doanh thu của ${s.label}` : undefined}
              style={{ background: v > 0 && max > 0 ? `rgba(18,102,78,${(0.3 * v / max).toFixed(2)})` : undefined, fontWeight: s.peak === p.hour ? 800 : undefined }}>{v ? short(v) : '—'}</td>
          })}
        </tr>
      ))}</tbody>
      <tfoot><tr><td><b>Cả ngày</b></td>{rows.map((s) => <td key={s.key} className="num"><b>{short(s.total)}</b></td>)}</tr></tfoot>
    </table></div>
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
