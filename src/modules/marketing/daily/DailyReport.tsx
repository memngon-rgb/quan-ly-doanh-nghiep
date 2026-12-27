import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuth } from '../../../core/auth'
import { addDays, iso, num, pct, short, vnDate } from '../../../core/format'
import { Empty, ErrorBox, Loading, Modal, useAsync, useToast } from '../../../core/ui'
import { latestSaleDate, listLaunches, loadDailyData, saveLaunch } from './api'
import { itemCatalog, matchLaunch, type LaunchMatch } from './launchMatch'
import { C_AVG, C_CUR, C_PREV, GroupBars, Legend, LineChart, type BarGroup } from './charts'
import { buildHourReport, hourSummary } from './hours'
import HoursSection from './HoursSection'
import { buildDrinkReport } from './drinks'
import D5Check from './D5Check'
import DrinkSection from './DrinkSection'
import { buildSocialReport } from './social'
import SocialSection from './SocialSection'
import { listPosts } from '../api'
import Launches, { SectionError, ddmm, signedPct, signedShort, toneColor, weekday, type LaunchEval } from './Launches'
import { buildPeriodProducts, buildPeriodReport, buildShortInsights, makePeriod } from './period'
import { STOP_DAYS, evaluateLaunch } from './products'
import { buildDailyReport, withB2BAsChannel } from './report'
import type { DailyData, HourReport, Launch, Level, Mode, Period, PeriodCompare, PeriodReport, PeriodSegment, ProductClass, ProductReport, ShortInsight } from './types'

const LEVEL: Record<Level, { label: string; color: string; bg: string; ink: string }> = {
  alarm: { label: 'Báo động', color: 'var(--mem-danger)', bg: '#fff0ec', ink: '#b3261e' },
  watch: { label: 'Cần chú ý', color: '#d59a32', bg: '#fff5e5', ink: '#9a6b14' },
  ok: { label: 'Ổn', color: '#3b9260', bg: '#e9f6ec', ink: '#2f7a50' },
  good: { label: 'Tốt', color: 'var(--mem-green)', bg: '#e9f6ec', ink: 'var(--mem-green)' },
  unknown: { label: 'Chưa đủ số', color: '#b7c3bd', bg: '#eef2ed', ink: '#5c7069' },
}
const Dot = ({ level }: { level: Level }) => <span className="rp-dot" style={{ background: LEVEL[level].color }} aria-label={LEVEL[level].label} />

const CLS: Record<ProductClass, { label: string; cls: string }> = {
  core: { label: 'Chủ lực', cls: 'mem-tag-success' }, rising: { label: 'Đang tăng', cls: 'mem-tag-success' },
  falling: { label: 'Đang giảm', cls: 'mem-tag-danger' }, weak: { label: 'Yếu', cls: 'mem-tag-warning' },
  new: { label: 'Món mới', cls: 'mem-tag-neutral' }, normal: { label: 'Bình thường', cls: 'mem-tag-neutral' },
}
type ProdTab = 'top' | 'rising' | 'falling' | 'weak' | 'fresh'
const PROD_TABS: [ProdTab, string][] = [['top', 'Bán chạy'], ['rising', 'Đang tăng'], ['falling', 'Đang giảm'], ['weak', 'Yếu'], ['fresh', 'Món mới']]
const MODES: [Mode, string][] = [['day', 'Ngày'], ['week', 'Tuần'], ['month', 'Tháng']]

/** Kết quả một phép tính: giá trị hoặc lỗi (hàm tính toán ném lỗi không được làm sập trang). */
interface Safe<T> { v: T | null; err: unknown }
function safe<T>(f: () => T): Safe<T> {
  try { return { v: f(), err: null } } catch (e) { return { v: null, err: e } }
}
const fail = <T,>(err: unknown): Safe<T> => ({ v: null, err })

/* ---------- Ngày ---------- */
const dowMon = (s: string) => (new Date(`${s}T00:00:00`).getDay() + 6) % 7 // 0 = thứ Hai
const monday = (s: string) => addDays(s, -dowMon(s))
const monthEnd = (s: string) => { const [y, m] = s.split('-').map(Number); return iso(new Date(y, m, 0)) }
/** Ngày bắt đầu tải: đủ 120 ngày (8 tuần cùng thứ, nền món) và đủ 3 tháng trước tháng đang xem (TB 3 tháng). */
function loadFrom(date: string): string {
  const [y, m] = date.split('-').map(Number)
  const m3 = iso(new Date(y, m - 4, 1))
  const d120 = addDays(date, -120)
  return m3 < d120 ? m3 : d120
}
/** Lùi/tiến một kỳ: ngày ±1; tuần → Chủ nhật tuần trước/sau; tháng → ngày cuối tháng trước/sau. */
function stepDate(mode: Mode, date: string, dir: -1 | 1): string {
  if (mode === 'day') return addDays(date, dir)
  if (mode === 'week') return dir < 0 ? addDays(monday(date), -1) : addDays(monday(date), 13)
  return dir < 0 ? addDays(`${date.slice(0, 8)}01`, -1) : monthEnd(addDays(monthEnd(date), 1))
}

/** ▲ 8% (màu) + nhãn mốc. */
function Delta({ v, label, small }: { v: number | null; label: string; small?: boolean }) {
  return (
    <div className={small ? 'rp-d2' : 'rp-d'}>
      {v == null ? <span className="m">— so {label}</span> : <><b style={{ color: toneColor(v) }}>{v >= 0 ? '▲' : '▼'} {pct(Math.abs(v))}</b> <span className="m">so {label}</span></>}
    </div>
  )
}
function Kpi({ label, value, title, main, sub }: { label: string; value: string; title?: string; main?: ReactNode; sub?: ReactNode }) {
  return (
    <div title={title}>
      <div className="rp-lbl">{label}</div>
      <div className="mem-kpi" style={{ margin: '1px 0 2px' }}>{value}</div>
      {main}{sub}
    </div>
  )
}
const cmpKpi = (c: PeriodCompare, p: Period, fmt: (n: number) => string) => ({
  value: fmt(c.value),
  title: `${p.avgLabel}: ${c.avg == null ? '—' : fmt(c.avg)} · ${p.prevLabel}: ${c.prev == null ? '—' : fmt(c.prev)}`,
  main: <Delta v={c.pctAvg} label={p.avgLabel} />,
  sub: <Delta v={c.pctPrev} label={p.prevLabel} small />,
})

/** Thẻ tổng quan: mức + 1 câu + 4 ô số. */
function Overview({ r, forecast, onCopy, mode }: { r: PeriodReport; forecast: ReturnType<typeof buildDailyReport>['forecast'] | null; onCopy: () => void; mode: Mode }) {
  const p = r.period
  const lv: Level = r.hasData ? r.retail.net.level : 'unknown'
  const L = LEVEL[lv]
  const a = r.retail.net.pctAvg
  const RL = r.revLabel
  const b2bRow = r.channels.find((c) => c.key === 'b2b')
  const b2bNote = RL === 'Doanh thu' ? (b2bRow && b2bRow.net.value > 0 ? ` (gồm B2B ${short(b2bRow.received ?? b2bRow.net.value)})` : ' (không có B2B)') : ''
  const sentence = !r.hasData
    ? `Chưa có doanh thu ${p.label}. Số liệu iPOS có thể chưa về.`
    : `${RL} ${p.label}: ${short(r.retail.net.value)}${b2bNote}${a == null ? '' : `, ${signedPct(a)} so ${p.avgLabel}`}`
  const perDay = p.days > 0 ? r.retail.net.value / p.days : 0
  return (
    <div className="mem-card" style={{ borderLeft: `4px solid ${L.color}` }}>
      <div className="rp-sum">
        <span className="rp-pill" style={{ background: L.bg, color: L.ink }}>{L.label}</span>
        <div className="rp-sent">{sentence}
          {RL === 'Bán lẻ' && mode === 'day' && r.b2b.net > 0 && <span className="mem-caption" style={{ fontWeight: 500 }}> · B2B {short(r.b2b.net)} riêng</span>}
        </div>
        <button className="mem-btn mem-btn-sm" onClick={onCopy} title="Chép đoạn tóm tắt để gửi Zalo">Chép báo cáo</button>
      </div>
      {r.missingDays.length > 0 && (
        <div className="mem-caption" style={{ color: '#9a6b14', marginTop: 4 }}>
          Thiếu số {r.missingDays.length} ngày: {r.missingDays.slice(0, 6).map(ddmm).join(', ')}{r.missingDays.length > 6 ? '…' : ''}. Tổng kỳ chưa gồm các ngày này; phần so sánh đã quy về cùng số ngày có số.
        </div>
      )}
      {r.hasData && (
        <div className="kpi-strip">
          <Kpi label={RL === 'Doanh thu' ? 'Doanh thu (gồm B2B)' : 'Doanh thu bán lẻ'} {...cmpKpi(r.retail.net, p, short)} />
          <Kpi label="Số đơn" {...cmpKpi(r.retail.orders, p, num)} />
          <Kpi label="TB/đơn" {...cmpKpi(r.retail.aov, p, short)} />
          {mode === 'day' ? (
            <Kpi label={forecast ? `Dự báo bán lẻ ${weekday(forecast.date)} ${ddmm(forecast.date)}` : 'Dự báo ngày mai'} value={forecast ? short(forecast.expected) : '—'}
              title={forecast?.basis} main={<div className="rp-d"><span className="m">{forecast ? `khoảng ${short(forecast.low)}–${short(forecast.high)}` : 'chưa đủ dữ liệu'}</span></div>} />
          ) : RL === 'Doanh thu' && b2bRow ? (
            <Kpi label="Trong đó B2B" value={short(b2bRow.received ?? b2bRow.net.value)} title={`${p.prevLabel}: ${b2bRow.net.prev == null ? '—' : short(b2bRow.net.prev)} · ${p.avgLabel}: ${b2bRow.net.avg == null ? '—' : short(b2bRow.net.avg)}`}
              main={<div className="rp-d"><span className="m">{num(b2bRow.orders)} đơn · {pct(Math.round(b2bRow.share * 1000) / 1000)} doanh số</span></div>}
              sub={<Delta v={b2bRow.net.pctPrev} label={p.prevLabel} small />} />
          ) : r.b2b.net > 0 ? (
            <Kpi label="B2B (tính riêng)" value={short(r.b2b.net)} main={<div className="rp-d"><span className="m">{num(r.b2b.orders)} đơn · không vào so sánh</span></div>} />
          ) : (
            <Kpi label="TB mỗi ngày" value={short(perDay)} main={<div className="rp-d"><span className="m">{p.days} ngày trong kỳ</span></div>} />
          )}
        </div>
      )}
    </div>
  )
}

/** Tập trung: tối đa 4 dòng gọn, bấm để xem chi tiết. */
function Focus({ items }: { items: ShortInsight[] }) {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <div className="mem-card stack" style={{ gap: 4 }}>
      <div className="section-title">Tập trung</div>
      {!items.length ? <div className="mem-caption">Không có điểm nào nổi bật cần chú ý.</div> : (
        <div className="rp-focus">{items.slice(0, 4).map((x, i) => (
          <button key={i} className="rp-fi" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i} title={x.detail ? 'Bấm để xem chi tiết' : undefined}>
            <Dot level={x.level} />
            <span style={{ minWidth: 0 }}>
              <b>{x.title}</b> <span className="s">{x.short}</span>
              {open === i && x.detail && <span className="det">{x.detail}</span>}
            </span>
          </button>
        ))}</div>
      )}
    </div>
  )
}

/** Thẻ biểu đồ toàn chiều ngang: so theo thứ (tuần này / tuần trước / TB 4 tuần), lũy kế tháng, 12 tuần. */
type ChartTab = 'weekday' | 'cum' | 'weeks'
function TrendCard({ r, mode }: { r: PeriodReport; mode: Mode }) {
  const tabs: [ChartTab, string][] = mode === 'month' ? [['cum', 'Lũy kế tháng'], ['weeks', '12 tuần'], ['weekday', 'Theo thứ']] : [['weekday', 'Theo thứ'], ['weeks', '12 tuần']]
  const [tab, setTab] = useState<ChartTab>(tabs[0][0])
  const t = tabs.some((x) => x[0] === tab) ? tab : tabs[0][0]
  const to = r.period.to
  const mNow = Number(to.slice(5, 7))
  const mPrev = mNow === 1 ? 12 : mNow - 1

  let legend: ReactNode, chart: ReactNode
  if (t === 'weekday') {
    legend = <Legend items={[{ label: 'Tuần này', color: C_CUR }, { label: 'Tuần trước', color: C_PREV }, { label: 'TB 4 tuần', color: C_AVG, kind: 'tick' }]} />
    const groups: BarGroup[] = r.weekdays.map((d) => ({
      key: d.date, label: d.label, sub: ddmm(d.date), hl: d.date === to,
      bars: [{ v: d.cur, color: C_CUR }, { v: d.prev, color: C_PREV }], tick: d.avg,
      top: d.cur != null ? short(d.cur) : undefined,
      info: (
        <><b>{d.label} {ddmm(d.date)}</b>: {d.cur == null ? <span className="m">chưa có số</span> : short(d.cur)}
          <span className="m"> · tuần trước {d.prev == null ? '—' : short(d.prev)} · TB 4 tuần {d.avg == null ? '—' : short(d.avg)}</span>
          {d.cur != null && d.avg ? <b style={{ color: toneColor(d.cur - d.avg) }}> {signedPct((d.cur - d.avg) / d.avg)}</b> : null}</>
      ),
    }))
    chart = <GroupBars groups={groups} ariaLabel="Doanh thu bán lẻ theo thứ: tuần này, tuần trước, TB 4 tuần" />
  } else if (t === 'weeks') {
    legend = <Legend items={[{ label: 'Tuần đang xem', color: C_CUR }, { label: 'Tuần khác', color: C_PREV }, { label: 'Quy ra 7 ngày', color: C_CUR, kind: 'dash' }]} />
    const curWeek = monday(to)
    const groups: BarGroup[] = r.weeks.map((w) => {
      const on = w.weekStart === curWeek
      return {
        key: w.weekStart, label: ddmm(w.weekStart), hl: on,
        bars: [{ v: w.retail, color: on ? C_CUR : C_PREV, ghost: w.days > 0 && w.days < 7 ? w.perDay * 7 : null }],
        top: short(w.retail),
        info: <><b>{w.label}</b>: {short(w.retail)} <span className="m">· {w.days} ngày · {short(w.perDay)}/ngày</span></>,
      }
    })
    chart = <GroupBars groups={groups} ariaLabel="Doanh thu bán lẻ 12 tuần gần nhất" />
  } else {
    legend = <Legend items={[{ label: `Tháng ${mNow}`, color: C_CUR, kind: 'line' }, { label: `Tháng ${mPrev}`, color: C_PREV, kind: 'line' }]} />
    const pts = r.cumulative
    chart = (
      <LineChart xs={pts.map((p) => p.day)} ariaLabel="Doanh thu bán lẻ lũy kế theo ngày trong tháng"
        series={[{ key: 'prev', label: `T${mPrev}`, color: C_PREV, values: pts.map((p) => p.prev) }, { key: 'cur', label: `T${mNow}`, color: C_CUR, values: pts.map((p) => p.cur) }]}
        info={(i) => {
          const p = pts[i]
          return (
            <><b>Ngày {p.day}</b>: tháng {mNow} {p.cur == null ? <span className="m">chưa có</span> : short(p.cur)}
              <span className="m"> · tháng {mPrev} {p.prev == null ? '—' : short(p.prev)}</span>
              {p.cur != null && p.prev ? <b style={{ color: toneColor(p.cur - p.prev) }}> {signedPct((p.cur - p.prev) / p.prev)}</b> : null}</>
          )
        }} />
    )
  }
  return (
    <div className="mem-card stack" style={{ gap: 6 }}>
      <div className="rp-ch-head">
        <div className="row" style={{ gap: 10 }}>
          <div className="section-title">{mode === 'month' ? 'So sánh theo tháng' : 'So sánh theo tuần'}</div>
          <div className="seg rp-seg-sm" role="tablist" aria-label="Kiểu biểu đồ">
            {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={t === k} className={t === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
          </div>
        </div>
        {legend}
      </div>
      {chart}
    </div>
  )
}

/** Bảng kênh / chi nhánh: 4 cột, chi tiết trong tooltip của dòng. */
/** "Tiệm Xôi Mềm - CN Cửu Long" → "Cửu Long" cho gọn. */
function shortName(n: string): string { return n.replace(/^.*?\bCN\s+/i, '') || n }

function SegTable({ title, rows, p }: { title: string; rows: PeriodSegment[]; p: Period }) {
  return (
    <div className="mem-card stack" style={{ gap: 6 }}>
      <div className="section-title">{title}</div>
      {!rows.length ? <div className="mem-caption">Không có doanh thu trong kỳ.</div> : (
        <div className="table-wrap"><table className="tbl keep">
          <thead><tr><th>{title === 'Kênh bán' ? 'Kênh' : 'Chi nhánh'}</th><th className="num">Doanh thu</th><th className="num" title={`So với ${p.avgLabel}`}>vs TB</th><th className="num" title={`Doanh thu trừ ${p.avgLabel}`}>Chênh lệch</th></tr></thead>
          <tbody>{rows.map((s) => (
            <tr key={s.key} title={`${num(s.orders)} đơn · TB/đơn ${s.aov == null ? '—' : short(s.aov)} · tỉ trọng ${pct(s.share)} · ${p.prevLabel} ${s.net.pctPrev == null ? '—' : signedPct(s.net.pctPrev)}`}>
              <td style={{ whiteSpace: 'nowrap' }}><Dot level={s.net.level} /> <b>{s.label}</b></td>
              <td className="num">{short(s.net.value)}</td>
              <td className="num" style={{ color: toneColor(s.net.pctAvg), fontWeight: 700 }}>{s.net.pctAvg == null ? '—' : signedPct(s.net.pctAvg)}</td>
              <td className="num" style={{ color: toneColor(s.contribution), fontWeight: 700 }}>{s.contribution == null ? '—' : signedShort(s.contribution)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  )
}

/** Kênh: đo bằng doanh số (giá bán trên app / tại quầy), kèm đơn, tỉ trọng, so kỳ trước / TB và thực nhận. */
function ChannelTable({ rows, p, since, withB2B }: { rows: PeriodSegment[]; p: Period; since: string | null; withB2B: boolean }) {
  const add = (xs: PeriodSegment[]) => xs.reduce((a, s) => ({ gross: a.gross + s.net.value, orders: a.orders + s.orders, recv: a.recv + (s.received ?? 0) }), { gross: 0, orders: 0, recv: 0 })
  const sum = add(rows)
  const hasB2B = rows.some((s) => s.key === 'b2b' && (s.net.value !== 0 || s.orders > 0))
  const retailSum = hasB2B ? add(rows.filter((s) => s.key !== 'b2b')) : null
  const totRow = (label: string, t: typeof sum, share: string) => (
    <tr>
      <td><b>{label}</b></td>
      <td className="num"><b>{short(t.gross)}</b></td>
      <td className="num">{share}</td>
      <td className="num"><b>{num(t.orders)}</b></td>
      <td className="num">{t.orders > 0 ? short(t.gross / t.orders) : '—'}</td>
      <td /><td /><td />
      <td className="num"><b>{short(t.recv)}</b>{t.gross > 0 && t.recv < t.gross && <span className="mem-caption"> −{Math.round((1 - t.recv / t.gross) * 100)}%</span>}</td>
    </tr>
  )
  // Kỳ so sánh rơi vào trước ngày đầu tiên có số theo kênh → báo rõ thay vì để cột trống không lý do
  const noCmp = rows.length > 0 && rows.every((s) => s.net.pctPrev == null && s.net.pctAvg == null)
  const pc = (v: number | null) => <td className="num" style={{ color: toneColor(v), fontWeight: 700 }}>{v == null ? '—' : signedPct(v)}</td>
  return (
    <div className="mem-card stack" style={{ gap: 6 }}>
      <div className="section-title">Kênh bán <span className="mem-caption" style={{ fontWeight: 500 }}>· {p.label} · theo doanh số (giá bán){withB2B ? ' · gồm B2B' : ' · chưa gồm B2B'}</span></div>
      {noCmp && since && since > p.prevFrom && <div className="mem-caption">Chưa có số theo kênh của {p.prevLabel} (số theo kênh có từ {vnDate(since)}), nên chưa so sánh được.</div>}
      {!rows.length ? <div className="mem-caption">Không có doanh thu trong kỳ.</div> : (
        <div className="table-wrap"><table className="tbl keep">
          <thead><tr>
            <th>Kênh</th>
            <th className="num" title="Tổng giá bán, trước khuyến mãi và hoa hồng app">Doanh số</th>
            <th className="num">Tỉ trọng</th>
            <th className="num">Đơn</th>
            <th className="num">TB/đơn</th>
            <th className="num" title={`So với ${p.prevLabel}`}>vs {p.mode === 'day' ? 'tuần trước' : p.mode === 'week' ? 'tuần trước' : 'tháng trước'}</th>
            <th className="num" title={`So với ${p.avgLabel}`}>vs {p.avgLabel}</th>
            <th className="num" title={`Doanh số trừ ${p.avgLabel} (không có TB thì trừ ${p.prevLabel})`}>Chênh lệch</th>
            <th className="num" title="Tiền thực nhận sau khuyến mãi, hoa hồng app (thuế khấu trừ)">Thực nhận</th>
          </tr></thead>
          <tbody>{rows.map((s) => (
            <tr key={s.key} title={`${p.prevLabel}: ${s.net.prev == null ? '—' : short(s.net.prev)} · ${p.avgLabel}: ${s.net.avg == null ? '—' : short(s.net.avg)}`}>
              <td style={{ whiteSpace: 'nowrap' }}><Dot level={s.net.level} /> <b>{s.label}</b></td>
              <td className="num">{short(s.net.value)}</td>
              <td className="num">{pct(Math.round(s.share * 1000) / 1000)}</td>
              <td className="num">{num(s.orders)}</td>
              <td className="num">{s.aov == null ? '—' : short(s.aov)}</td>
              {pc(s.net.pctPrev)}
              {pc(s.net.pctAvg)}
              <td className="num" style={{ color: toneColor(s.contribution), fontWeight: 700 }}>{s.contribution == null ? '—' : signedShort(s.contribution)}</td>
              <td className="num" style={{ whiteSpace: 'nowrap' }}>{s.received == null ? '—' : short(s.received)}
                {s.feeRate != null && s.feeRate > 0.005 && <span className="mem-caption" title="Khuyến mãi + hoa hồng trên doanh số"> −{Math.round(s.feeRate * 100)}%</span>}</td>
            </tr>
          ))}</tbody>
          <tfoot>
            {retailSum && totRow('Bán lẻ (trừ B2B)', retailSum, sum.gross > 0 ? pct(Math.round((retailSum.gross / sum.gross) * 1000) / 1000) : '—')}
            {totRow(withB2B ? 'Tổng doanh thu' : 'Tổng bán lẻ', sum, '100%')}
          </tfoot>
        </table></div>
      )}
    </div>
  )
}

function ProductSection({ p, period }: { p: ProductReport; period: Period }) {
  const [tab, setTab] = useState<ProdTab>('top')
  const rows = p[tab].slice(0, 10)
  const day = period.mode === 'day'
  const caption = `${day ? `7 ngày đến ${ddmm(p.date)} so TB 4 tuần` : `${period.label} so ${period.prevLabel}`}${p.itemsLag ? ` · số món đến ${ddmm(p.date)}` : ''}`
  return (
    <div className="mem-card stack" style={{ gap: 6 }}>
      <div className="rp-ch-head">
        <div className="section-title">Sản phẩm <span className="mem-caption" style={{ fontWeight: 500 }}>· {caption}{p.chainPct7 != null && <> · chuỗi <b style={{ color: toneColor(p.chainPct7) }}>{signedPct(p.chainPct7)}</b></>}</span></div>
        <div className="seg scroll rp-seg-sm" role="tablist" aria-label="Nhóm sản phẩm">
          {PROD_TABS.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}{k !== 'top' && p[k].length ? ` (${p[k].length})` : ''}</button>
          ))}
        </div>
      </div>
      {!rows.length ? <div className="mem-caption" style={{ padding: '6px 0' }}>Không có món nào trong nhóm này.</div> : (
        <div className="table-wrap"><table className="tbl keep">
          <thead><tr><th>Món</th><th className="num">Doanh thu</th><th className="num">SL</th><th className="num">vs kỳ trước</th><th>Phân loại</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.code} title={`Tỉ trọng ${pct(r.share7)}${r.channelMix[0] ? ` · kênh chính ${r.channelMix[0].label} ${pct(r.channelMix[0].share)}` : ''}`}>
              <td><b>{r.name || r.code}</b> <span className="mem-caption">{r.code}</span></td>
              <td className="num">{short(r.revenue7)}</td>
              <td className="num">{num(r.qty7)}</td>
              <td className="num" style={{ color: toneColor(r.pct7), fontWeight: 700 }}
                title={[r.contribution7 == null ? '' : `Chênh ${signedShort(r.contribution7)}`, r.rel7 == null ? '' : `So với xu hướng chuỗi: ${signedPct(r.rel7)}`].filter(Boolean).join(' · ') || undefined}>
                {r.pct7 == null ? '—' : signedPct(r.pct7)}</td>
              <td><span className={`mem-tag ${CLS[r.cls].cls}`}>{CLS[r.cls].label}</span></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {p.stopped.length > 0 && (
        <div className="mem-caption" title={p.stopped.map((x) => `${x.name} (${x.code})${x.lastSeen ? ` · bán lần cuối ${ddmm(x.lastSeen)}` : ''}`).join('\n')}>
          Đã ẩn {p.stopped.length} món ngưng bán (món bán đều: {STOP_DAYS} ngày không bán; món bán thưa: 14 ngày): {p.stopped.slice(0, 4).map((x) => x.name).join(', ')}{p.stopped.length > 4 ? '…' : ''}
        </div>
      )}
    </div>
  )
}

/** Văn bản chép gửi Zalo cho kỳ tuần/tháng (≤ ~8 dòng). */
function periodText(r: PeriodReport, ins: ShortInsight[], scope: string): string {
  const p = r.period
  const c = r.retail
  const sp = (v: number | null) => (v == null ? '—' : signedPct(v))
  const seg = (rows: PeriodSegment[]) => rows.slice(0, 3).map((s) => `${s.label} ${short(s.net.value)} (${sp(s.net.pctAvg)})`).join(', ')
  const lines = [
    `BÁO CÁO KINH DOANH · ${p.label} · ${scope}`,
    ...(r.missingDays.length ? [`(Thiếu số ngày ${r.missingDays.map(ddmm).join(', ')})`] : []),
    `${r.revLabel}${r.revLabel === 'Doanh thu' ? ' (gồm B2B)' : ''}: ${short(c.net.value)} (${sp(c.net.pctAvg)} so ${p.avgLabel}; ${sp(c.net.pctPrev)} so ${p.prevLabel})`,
    `Đơn: ${num(c.orders.value)} (${sp(c.orders.pctAvg)}) · TB/đơn ${short(c.aov.value)} (${sp(c.aov.pctAvg)})${r.revLabel === 'Bán lẻ' && r.b2b.net > 0 ? ` · B2B ${short(r.b2b.net)} riêng` : ''}`,
  ]
  if (r.channels.length) lines.push(`Kênh: ${r.channels.slice(0, 5).map((s) => `${s.label} ${short(s.net.value)} (${sp(s.net.pctAvg ?? s.net.pctPrev)})`).join(', ')}`)
  if (r.branches.length > 1) lines.push(`Chi nhánh: ${seg(r.branches)}`)
  if (ins.length) lines.push('Tập trung:', ...ins.slice(0, 3).map((x) => `- ${x.title}: ${x.short}`))
  return lines.slice(0, 10).join('\n')
}

/** Dòng giờ bán trong đoạn chép gửi Zalo. */
function hoursText(h: HourReport): string {
  const s = hourSummary(h)
  return `\nGiờ bán: cao điểm ${s.top.map((x) => `${x}h`).join(', ')} (${pct(s.topShare)} bán lẻ)` +
    (s.drop ? `, hụt nhiều nhất ${s.drop.hour}h (${signedShort(s.drop.d)}/ngày)` : '') +
    (h.missingDays.length ? `, thiếu số giờ ngày ${h.missingDays.map(ddmm).join(', ')}` : '')
}

/** Marketing · Báo cáo kinh doanh: ngày / tuần / tháng. */
export default function DailyReport() {
  const { branches, can } = useAuth()
  const toast = useToast()
  const canEdit = can('mkt.edit')
  const branchNames = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches])
  const [sel, setSel] = useState<string[]>([]) // chi nhánh đang chọn; rỗng = tất cả
  const [mode, setMode] = useState<Mode>('day')
  const [date, setDate] = useState<string | null>(null)
  const [copyText, setCopyText] = useState<string | null>(null)
  // Gồm B2B vào mọi tổng/so sánh (mặc định bật, nhớ lựa chọn trên máy)
  const [withB2B, setWithB2B] = useState<boolean>(() => { try { return localStorage.getItem('rp.withB2B') !== '0' } catch { return true } })
  useEffect(() => { try { localStorage.setItem('rp.withB2B', withB2B ? '1' : '0') } catch { /* bỏ qua */ } }, [withB2B])

  const latest = useAsync(() => latestSaleDate(), [])
  useEffect(() => { if (!date && latest.data) setDate(latest.data) }, [latest.data, date])
  const launches = useAsync(() => listLaunches(), [])
  // Tải 1 lần cho mọi chi nhánh được xem, lọc chi nhánh ngay trên máy (đổi lựa chọn không phải tải lại)
  const d = useAsync(async () => (date ? { key: date, data: await loadDailyData(loadFrom(date), date, '') } : null), [date])
  // Bài đăng social: cùng khoảng ngày với doanh thu (thương hiệu, không theo chi nhánh)
  const posts = useAsync(async () => (date ? listPosts(loadFrom(date), date) : []), [date])
  const raw: DailyData | null = d.data && date && d.data.key === date ? d.data.data : null
  // Chi nhánh còn bán: có số trong 30 ngày gần nhất (chi nhánh đã đóng như Nguyễn Trãi tự ẩn)
  const shops = useMemo(() => {
    if (!raw || !date) return []
    const from = addDays(date, -30), live = new Set<string>()
    for (const r of raw.channels) if (r.sale_date >= from) live.add(r.branch_id)
    return branches.filter((b) => live.has(b.id) && !/công ty/i.test(b.name))
  }, [raw, date, branches])
  // Ngày đầu tiên có số theo kênh trong khoảng đã tải (để báo khi kỳ so sánh chưa có số)
  const chanSince = useMemo(() => {
    if (!raw || !raw.channels.length) return null
    let m = raw.channels[0].sale_date
    for (const r of raw.channels) if (r.sale_date < m) m = r.sale_date
    return m
  }, [raw])
  const selLive = useMemo(() => sel.filter((id) => shops.some((b) => b.id === id)), [sel, shops])
  const ready: DailyData | null = useMemo(() => {
    if (!raw) return null
    const keep = new Set(selLive.length ? selLive : shops.map((b) => b.id))
    if (!keep.size) return raw
    const f = <T extends { branch_id: string }>(r: T) => keep.has(r.branch_id)
    return { channels: raw.channels.filter(f), items: raw.items.filter(f), hours: (raw.hours ?? []).filter(f) }
  }, [raw, selLive, shops])
  const toggle = (id: string) => setSel((cur) => {
    const base = cur.filter((x) => shops.some((b) => b.id === x))
    const next = base.includes(id) ? base.filter((x) => x !== id) : [...base, id]
    return next.length >= shops.length ? [] : next
  })
  const scope = selLive.length ? selLive.map((id) => shortName(branchNames.get(id) ?? '')).join(' + ') : 'Toàn chuỗi'

  // Sản phẩm mới ghi tay chưa có mã: tự khớp với món mới trên D5 theo tên (dữ liệu mọi chi nhánh)
  const matches = useMemo(() => {
    const out = new Map<string, LaunchMatch>()
    if (!raw || !date || !launches.data) return out
    const pending = launches.data.filter((l) => l.is_active && !l.item_codes.length)
    if (!pending.length) return out
    const cat = itemCatalog(raw.items)
    for (const l of pending) { const m = matchLaunch(l, cat, loadFrom(date)); if (m) out.set(l.id, m) }
    return out
  }, [raw, date, launches.data])
  const launchList: Launch[] | null = useMemo(() => launches.data?.map((l) => {
    const m = matches.get(l.id)
    return m ? { ...l, item_codes: m.codes, launch_date: l.launch_date ?? m.firstSeen } : l
  }) ?? null, [launches.data, matches])
  // Người có quyền sửa: lưu luôn mã vừa khớp để lần sau không phải khớp lại (mỗi món thử 1 lần mỗi phiên)
  const saved = useRef(new Set<string>())
  useEffect(() => {
    if (!canEdit || !launches.data) return
    const todo = launches.data.filter((l) => matches.has(l.id) && !saved.current.has(l.id))
    if (!todo.length) return
    todo.forEach((l) => saved.current.add(l.id))
    void Promise.all(todo.map(async (l) => {
      const m = matches.get(l.id)!
      const { id, created_at: _c, ...rest } = l
      await saveLaunch({ ...rest, id, item_codes: m.codes, launch_date: l.launch_date ?? m.firstSeen })
      return `${l.name} → ${m.codes.join(', ')}`
    })).then((done) => { toast(`Đã tự gắn mã món: ${done.join('; ')}`); launches.reload() })
      .catch((e) => toast(`Chưa lưu được mã tự khớp: ${e instanceof Error ? e.message : String(e)}`, true))
  }, [matches, canEdit, launches.data]) // eslint-disable-line react-hooks/exhaustive-deps

  // Dữ liệu cho tổng/kênh/chi nhánh/món: gộp B2B như một kênh khi bật. Giờ bán, social, sản phẩm mới luôn tính bán lẻ.
  const view: DailyData | null = useMemo(() => (ready && withB2B ? withB2BAsChannel(ready) : ready), [ready, withB2B])

  const calc = useMemo(() => {
    if (!ready || !view || !date) return null
    const period = safe(() => makePeriod(mode, date))
    const report = safe(() => buildPeriodReport(view, mode, date, branchNames))
    const per = report.v?.period ?? period.v // kỳ thật (tuần/tháng có thể lùi về ngày cuối có số)
    const products = per ? safe(() => buildPeriodProducts(view, per)) : fail<ProductReport>(period.err)
    const hours = per ? safe(() => buildHourReport(ready.hours ?? [], per, ready.channels, branchNames)) : fail<ReturnType<typeof buildHourReport>>(period.err)
    const to = per?.to ?? date
    const evals: LaunchEval[] = (launchList ?? []).filter((l) => l.is_active && l.item_codes.length > 0 && l.launch_date != null && l.launch_date <= to).map((l) => {
      const r = safe(() => evaluateLaunch(ready, l, to))
      return { launch: l, result: r.v, error: r.err }
    })
    const results = evals.flatMap((e) => (e.result ? [e.result] : []))
    const insights = report.v && products.v ? safe(() => buildShortInsights(report.v!, products.v!, results, hours.v)) : fail<ShortInsight[]>(report.err ?? products.err)
    const daily = mode === 'day' ? safe(() => buildDailyReport(ready, date, branchNames)) : null
    // Bán kèm nước: luôn bán lẻ, theo chi nhánh đang chọn
    const drinks = per ? safe(() => buildDrinkReport(ready.items, ready.channels, per)) : fail<ReturnType<typeof buildDrinkReport>>(period.err)
    const social = per ? safe(() => buildSocialReport(posts.data ?? [], ready.channels, per)) : fail<ReturnType<typeof buildSocialReport>>(period.err)
    return { period, report, products, hours, evals, results, insights, daily, social, drinks }
  }, [ready, view, date, mode, branchNames, launchList, posts.data])

  async function copy() {
    if (!calc || !ready || !date) return
    const t = safe(() => {
      if (!calc.report.v) throw calc.report.err
      const fc = mode === 'day' ? calc.daily?.v?.forecast : null
      return periodText(calc.report.v, calc.insights.v ?? [], scope) +
        (fc ? `\nDự báo ${weekday(fc.date)} ${ddmm(fc.date)}: ~${short(fc.expected)}` : '') +
        (calc.hours.v?.peaks.length ? hoursText(calc.hours.v) : '') +
        (calc.drinks.v?.per100 != null ? `\nBán kèm nước: ${calc.drinks.v.per100.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%${calc.drinks.v.delta != null ? ` (${calc.drinks.v.delta >= 0 ? '+' : '−'}${Math.abs(calc.drinks.v.delta).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} điểm so ${calc.drinks.v.from === calc.drinks.v.to ? 'cùng thứ tuần trước' : 'kỳ trước'})` : ''}` : '')
    })
    if (!t.v) { toast('Chưa tạo được nội dung báo cáo', true); return }
    try { await navigator.clipboard.writeText(t.v); toast('Đã chép báo cáo, dán vào Zalo để gửi') } catch { setCopyText(t.v) }
  }

  const maxDate = latest.data ?? undefined
  const go = (dir: -1 | 1) => date && setDate((() => { const n = stepDate(mode, date, dir); return maxDate && n > maxDate ? maxDate : n })())
  const head = (
    <div className="rp-head">
      <h1 className="page-title">Báo cáo kinh doanh</h1>
      <div className="seg" role="tablist" aria-label="Kỳ báo cáo">
        {MODES.map(([k, l]) => <button key={k} role="tab" aria-selected={mode === k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{l}</button>)}
      </div>
      {date && (
        <div className="rp-nav">
          <button className="mem-btn mem-btn-sm" aria-label="Kỳ trước" onClick={() => go(-1)}>‹</button>
          <input type="date" className="input" value={date} max={maxDate} aria-label="Chọn ngày"
            onChange={(e) => e.target.value && setDate(maxDate && e.target.value > maxDate ? maxDate : e.target.value)} />
          <button className="mem-btn mem-btn-sm" aria-label="Kỳ sau" disabled={!maxDate || date >= maxDate} onClick={() => go(1)}>›</button>
          {maxDate && date < maxDate && <button className="mem-btn mem-btn-sm" onClick={() => setDate(maxDate)}>Mới nhất</button>}
        </div>
      )}
      <button className={`chip ${withB2B ? 'on' : ''}`} aria-pressed={withB2B} onClick={() => setWithB2B((v) => !v)}
        title="Bật: B2B tính vào tổng doanh thu, kênh, chi nhánh, món và so sánh. Tắt: chỉ bán lẻ (B2B ghi riêng). Giờ bán, social và sản phẩm mới luôn tính bán lẻ.">
        {withB2B ? '✓ ' : ''}Gồm B2B</button>
      {shops.length > 1 && (
        <div className="chip-row rp-chips">
          <button className={`chip ${!selLive.length ? 'on' : ''}`} aria-pressed={!selLive.length} onClick={() => setSel([])}>Tất cả</button>
          {shops.map((b) => <button key={b.id} className={`chip ${selLive.includes(b.id) ? 'on' : ''}`} aria-pressed={selLive.includes(b.id)} title="Bấm để chọn / bỏ chọn, chọn được nhiều chi nhánh" onClick={() => toggle(b.id)}>{shortName(b.name)}</button>)}
        </div>
      )}
    </div>
  )

  let body: ReactNode
  if (latest.loading) body = <Loading />
  else if (latest.error) body = <ErrorBox error={latest.error} retry={latest.reload} />
  else if (!latest.data) body = <Empty title="Chưa có doanh thu nào" hint="Doanh thu theo kênh từ iPOS sẽ tự về mỗi sáng." />
  else if (d.error) body = <ErrorBox error={d.error} retry={d.reload} />
  else if (!calc || !date || !ready) body = <Loading />
  else {
    const { period, report, products, hours, evals, insights, daily, social, drinks } = calc
    const r = report.v
    const per = r?.period ?? period.v
    body = (
      <>
        {!r ? <SectionError title="Tổng quan" error={report.err} /> : <Overview r={r} mode={mode} forecast={daily?.v?.forecast ?? null} onCopy={() => void copy()} />}
        {insights.v ? <Focus items={insights.v} /> : <SectionError title="Tập trung" error={insights.err} />}
        {r && <TrendCard key={mode} r={r} mode={mode} />}
        {!per ? <SectionError title="Giờ bán" error={period.err} /> : hours.v ? <HoursSection h={hours.v} period={per} /> : <SectionError title="Giờ bán" error={hours.err} />}
        {per && (drinks.v ? <DrinkSection key={`drink-${mode}`} d={drinks.v} period={per} /> : <SectionError title="Bán kèm nước" error={drinks.err} />)}
        {per && (social.v ? <SocialSection s={social.v} period={per} /> : <SectionError title="Social ↔ doanh thu" error={social.err} />)}
        {r && per && <ChannelTable rows={r.channels} p={per} since={chanSince} withB2B={withB2B} />}
        {r && per && r.branches.length > 1 && <SegTable title="Chi nhánh" rows={r.branches} p={per} />}
        {products.v && per ? <ProductSection p={products.v} period={per} /> : <SectionError title="Sản phẩm" error={products.err} />}
        <Launches data={ready} date={per?.to ?? date} launches={launchList} launchesError={launches.error} evals={evals} reload={launches.reload} canEdit={canEdit} />
      </>
    )
  }

  return (
    <div className="stack dense">
      {head}
      <D5Check />
      {body}
      {copyText != null && (
        <Modal title="Chép báo cáo" onClose={() => setCopyText(null)}>
          <div className="stack">
            <div className="mem-caption">Trình duyệt không cho chép tự động. Hãy chọn hết đoạn dưới đây và chép.</div>
            <textarea className="input" readOnly rows={12} value={copyText} autoFocus onFocus={(e) => e.currentTarget.select()} />
            <div className="row" style={{ justifyContent: 'flex-end' }}><button className="mem-btn" onClick={() => setCopyText(null)}>Đóng</button></div>
          </div>
        </Modal>
      )}
    </div>
  )
}
