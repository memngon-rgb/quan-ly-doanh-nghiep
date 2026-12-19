import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '../../../core/auth'
import { addDays, num, pct, short, vnDate } from '../../../core/format'
import { Empty, ErrorBox, Loading, Modal, PageHead, useAsync, useToast } from '../../../core/ui'
import { latestSaleDate, listLaunches, loadDailyData } from './api'
import { buildInsights, summaryText } from './insights'
import Launches, { SectionError, ddmm, signedPct, signedShort, toneColor, weekday, weekdayShort, type LaunchEval } from './Launches'
import { buildProductReport, evaluateLaunch } from './products'
import { buildDailyReport } from './report'
import type { Compare, DailyReport as Report, Insight, Level, ProductClass, ProductReport, ProductRow, SegmentRow } from './types'

const LEVEL: Record<Level, { label: string; cls: string; color: string; bg: string }> = {
  alarm: { label: 'Báo động', cls: 'mem-tag-danger', color: 'var(--mem-danger)', bg: '#fff0ec' },
  watch: { label: 'Cần chú ý', cls: 'mem-tag-warning', color: '#d59a32', bg: '#fff5e5' },
  ok: { label: 'Ổn', cls: 'mem-tag-success', color: '#3b9260', bg: '#e9f6ec' },
  good: { label: 'Tốt', cls: 'mem-tag-success', color: 'var(--mem-green)', bg: '#e9f6ec' },
  unknown: { label: 'Chưa đủ dữ liệu', cls: 'mem-tag-neutral', color: '#b7c3bd', bg: '#eef2ed' },
}
const LevelTag = ({ level }: { level: Level }) => <span className={`mem-tag ${LEVEL[level].cls}`}>{LEVEL[level].label}</span>

const CLS: Record<ProductClass, { label: string; cls: string }> = {
  core: { label: 'Chủ lực', cls: 'mem-tag-success' }, rising: { label: 'Đang tăng', cls: 'mem-tag-success' },
  falling: { label: 'Đang giảm', cls: 'mem-tag-danger' }, weak: { label: 'Yếu', cls: 'mem-tag-warning' },
  new: { label: 'Món mới', cls: 'mem-tag-neutral' }, normal: { label: 'Bình thường', cls: 'mem-tag-neutral' },
}

type ProdTab = 'top' | 'rising' | 'falling' | 'weak' | 'fresh'
const PROD_TABS: [ProdTab, string, string][] = [
  ['top', 'Bán chạy', 'Chưa có món nào'],
  ['rising', 'Đang tăng', 'Không có món nào tăng rõ so với 4 tuần trước'],
  ['falling', 'Đang giảm', 'Không có món nào giảm rõ so với 4 tuần trước'],
  ['weak', 'Yếu', 'Không có món nào bán yếu'],
  ['fresh', 'Món mới', 'Không có món mới bắt đầu bán gần đây'],
]

/** Kết quả một phép tính: giá trị hoặc lỗi (hàm tính toán ném lỗi không được làm sập trang). */
interface Safe<T> { v: T | null; err: unknown }
function safe<T>(f: () => T): Safe<T> {
  try { return { v: f(), err: null } } catch (e) { return { v: null, err: e } }
}

const change = (v: number, base: number | null) => (base == null || !base ? null : (v - base) / base)

/** Một dòng so sánh trong thẻ KPI: nhãn · ▲/▼ % · (mốc). */
function CmpLine({ label, value, base, fmt }: { label: string; value: number; base: number | null; fmt: (n: number) => string }) {
  const c = change(value, base)
  return (
    <div className="spread mem-caption" style={{ columnGap: 6, rowGap: 0 }}>
      <span>{label}</span>
      {c == null ? <span>chưa so được</span> : (
        <span style={{ whiteSpace: 'nowrap' }} title={`Mốc: ${fmt(base!)}`}>
          <b style={{ color: toneColor(c) }}>{c >= 0 ? '▲' : '▼'} {signedPct(c)}</b>
        </span>
      )}
    </div>
  )
}

function KpiCard({ label, cmp, fmt }: { label: string; cmp: Compare; fmt: (n: number) => string }) {
  return (
    <div className="mem-card stack" style={{ gap: 6 }}>
      <div className="spread"><span className="mem-caption">{label}</span><LevelTag level={cmp.level} /></div>
      <div className="mem-kpi">{fmt(cmp.value)}</div>
      <div className="stack" style={{ gap: 3 }}>
        <CmpLine label="vs hôm trước" value={cmp.value} base={cmp.prevDay} fmt={fmt} />
        <CmpLine label="vs cùng thứ tuần trước" value={cmp.value} base={cmp.sameWeekdayLastWeek} fmt={fmt} />
        <CmpLine label="vs TB 4 cùng thứ" value={cmp.value} base={cmp.sameWeekdayAvg} fmt={fmt} />
      </div>
    </div>
  )
}

/** Bảng kênh bán / chi nhánh. */
function SegmentTable({ title, first, rows, caption }: { title: string; first: string; rows: SegmentRow[]; caption?: ReactNode }) {
  return (
    <div className="mem-card stack" style={{ gap: 10 }}>
      <div className="section-title">{title}</div>
      {!rows.length ? <Empty title="Không có doanh thu trong ngày" /> : (
        <div className="table-wrap"><table className="tbl">
          <thead><tr><th>{first}</th><th className="num">Doanh thu</th><th className="num">Tỉ trọng</th><th className="num">vs TB cùng thứ</th>
            <th className="num">Chênh lệch</th><th className="num">Đơn</th><th className="num">TB/đơn</th><th>Trạng thái</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.key}>
              <td><b>{r.label}</b></td>
              <td className="num" data-label="Doanh thu" title={num(r.net.value)}>{short(r.net.value)}</td>
              <td className="num" data-label="Tỉ trọng">{pct(r.share)}</td>
              <td className="num" data-label="vs TB cùng thứ" style={{ color: toneColor(r.net.pctVsSameWeekdayAvg), fontWeight: 700 }}>
                {r.net.pctVsSameWeekdayAvg == null ? '—' : signedPct(r.net.pctVsSameWeekdayAvg)}</td>
              <td className="num" data-label="Chênh lệch" style={{ color: toneColor(r.contribution), fontWeight: 700 }}>{r.contribution == null ? '—' : signedShort(r.contribution)}</td>
              <td className="num" data-label="Đơn">{num(r.orders.value)}</td>
              <td className="num" data-label="TB/đơn">{r.aov == null ? '—' : short(r.aov)}</td>
              <td data-label="Trạng thái"><LevelTag level={r.net.level} /></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {caption && <div className="mem-caption">{caption}</div>}
    </div>
  )
}

function DayChart({ r }: { r: Report }) {
  const max = Math.max(0, ...r.series.map((p) => Math.max(p.retail, p.sameWeekdayAvg ?? 0)))
  return (
    <div className="mem-card stack" style={{ gap: 10 }}>
      <div className="section-title">Doanh thu bán lẻ 28 ngày</div>
      {!r.series.length ? <Empty title="Chưa có số liệu" /> : (
        <div className="bars" style={{ gap: 3, height: 170 }} role="img" aria-label={`Doanh thu bán lẻ 28 ngày đến ${vnDate(r.date)}`}>
          {r.series.map((p) => {
            const on = p.date === r.date
            return (
              <div key={p.date} className="col" title={`${weekday(p.date)} ${ddmm(p.date)}: ${short(p.retail)} · ${num(p.orders)} đơn${p.sameWeekdayAvg != null ? ` · TB cùng thứ ${short(p.sameWeekdayAvg)}` : ''}${p.b2b ? ` · B2B ${short(p.b2b)} (không vẽ)` : ''}`}>
                {on && <span className="x" style={{ fontWeight: 800, color: 'var(--mem-ink)' }}>{short(p.retail)}</span>}
                <div className="pair" style={{ position: 'relative' }}>
                  <div className="b rev" style={{ width: '72%', maxWidth: 26, height: max ? `${(p.retail / max) * 100}%` : 0, background: on ? 'var(--mem-green)' : undefined, opacity: on ? 1 : 0.5 }} />
                  {p.sameWeekdayAvg != null && max > 0 && (
                    <div aria-hidden style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)', width: '90%', maxWidth: 32, height: 2, borderRadius: 1, background: 'var(--mem-ink)', opacity: 0.55, bottom: `calc(${(p.sameWeekdayAvg / max) * 100}% - 1px)` }} />
                  )}
                </div>
                <span className={`x${weekdayShort(p.date) === weekdayShort(r.date) ? '' : ' minor'}`} style={on ? { fontWeight: 800, color: 'var(--mem-ink)' } : undefined}>{weekdayShort(p.date)}</span>
              </div>
            )
          })}
        </div>
      )}
      <div className="legend" style={{ flexWrap: 'wrap' }}>
        <span><i style={{ background: '#4d9d75', opacity: 0.5 }} />Doanh thu bán lẻ</span>
        <span><i style={{ background: 'var(--mem-green)' }} />Ngày đang xem</span>
        <span><i style={{ background: 'var(--mem-ink)', opacity: 0.55, height: 2, verticalAlign: 'middle' }} />TB 4 cùng thứ trước đó</span>
      </div>
    </div>
  )
}

function ProductSection({ p }: { p: ProductReport }) {
  const [tab, setTab] = useState<ProdTab>('top')
  const rows: ProductRow[] = p[tab]
  const empty = PROD_TABS.find((t) => t[0] === tab)![2]
  return (
    <div className="mem-card stack" style={{ gap: 12 }}>
      <div className="spread">
        <div className="section-title">Sản phẩm</div>
        <div className="seg scroll" role="tablist" aria-label="Nhóm sản phẩm">
          {PROD_TABS.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}{k !== 'top' && p[k].length ? ` (${p[k].length})` : ''}</button>
          ))}
        </div>
      </div>
      {!rows.length ? <Empty title={empty} /> : (
        <div className="table-wrap"><table className="tbl">
          <thead><tr><th>Món</th><th className="num">Doanh thu 7 ngày</th><th className="num">SL 7 ngày</th><th className="num">Tỉ trọng</th><th className="num">vs 4 tuần trước</th><th>Kênh chính</th><th>Phân loại</th></tr></thead>
          <tbody>{rows.map((r) => {
            const top = r.channelMix[0]
            return (
              <tr key={r.code}>
                <td><b>{r.name || r.code}</b><div className="mem-caption">{r.code} · bán từ {vnDate(r.firstSeen)}</div></td>
                <td className="num" data-label="Doanh thu 7 ngày" title={num(r.revenue7)}>{short(r.revenue7)}</td>
                <td className="num" data-label="SL 7 ngày">{num(r.qty7)}</td>
                <td className="num" data-label="Tỉ trọng">{pct(r.share7)}</td>
                <td className="num" data-label="vs 4 tuần trước" style={{ color: toneColor(r.pct7), fontWeight: 700 }}
                  title={[r.contribution7 == null ? '' : `Chênh ${signedShort(r.contribution7)} / 7 ngày`, r.rel7 == null ? '' : `So với xu hướng chung của chuỗi: ${signedPct(r.rel7)}`].filter(Boolean).join(' · ') || undefined}>
                  {r.pct7 == null ? '—' : signedPct(r.pct7)}
                  {r.rel7 != null && p.chainPct7 != null && <div className="mem-caption" style={{ color: toneColor(r.rel7), fontWeight: 600 }}>{signedPct(r.rel7)} so chuỗi</div>}</td>
                <td data-label="Kênh chính">{top ? `${top.label} ${pct(top.share)}` : '—'}</td>
                <td data-label="Phân loại"><span className={`mem-tag ${CLS[r.cls].cls}`}>{CLS[r.cls].label}</span></td>
              </tr>
            )
          })}</tbody>
        </table></div>
      )}
      <div className="mem-caption">
        7 ngày = {ddmm(addDays(p.date, -6))}–{ddmm(p.date)}; so với trung bình 7 ngày của 4 tuần trước đó ({ddmm(addDays(p.date, -34))}–{ddmm(addDays(p.date, -7))}). Tỉ trọng tính trên doanh thu bán lẻ 7 ngày, không gồm B2B.
        {p.chainPct7 != null && <> Cả chuỗi: <b style={{ color: toneColor(p.chainPct7) }}>{signedPct(p.chainPct7)}</b>; dòng “so chuỗi” cho biết món tăng/giảm hơn hay kém xu hướng chung.</>}
        {p.itemsLag && <> <b>Số liệu món mới đến ngày {ddmm(p.date)}</b> (dữ liệu món thường về trễ hơn doanh thu kênh 1 ngày).</>}
      </div>
    </div>
  )
}

function InsightList({ items }: { items: Insight[] }) {
  return (
    <div className="mem-card stack" style={{ gap: 10 }}>
      <div className="section-title">Tập trung vào đâu</div>
      {!items.length ? <div className="mem-caption">Chưa có điểm nào nổi bật cần chú ý.</div> : items.map((x, i) => (
        <div key={i} style={{ borderLeft: `4px solid ${LEVEL[x.level].color}`, background: '#fafcf9', borderRadius: '0 10px 10px 0', padding: '10px 14px' }}>
          <div className="row" style={{ gap: 8 }}><b>{x.title}</b><LevelTag level={x.level} /></div>
          {x.detail && <div style={{ fontSize: 13, marginTop: 3 }}>{x.detail}</div>}
        </div>
      ))}
    </div>
  )
}

/** Marketing · Báo cáo kinh doanh ngày: tình hình bán lẻ so với cùng thứ, kênh, chi nhánh, món, sản phẩm mới. */
export default function DailyReport() {
  const { branches, can } = useAuth()
  const toast = useToast()
  const canEdit = can('mkt.edit')
  const shops = useMemo(() => branches.filter((b) => b.is_active && !/công ty/i.test(b.name)), [branches])
  const branchNames = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches])
  const [branch, setBranch] = useState('')
  const [date, setDate] = useState<string | null>(null)
  const [copyText, setCopyText] = useState<string | null>(null)

  const latest = useAsync(() => latestSaleDate(), [])
  useEffect(() => { if (!date && latest.data) setDate(latest.data) }, [latest.data, date])
  const launches = useAsync(() => listLaunches(), [])
  const d = useAsync(async () => (date ? { key: `${branch}|${date}`, data: await loadDailyData(addDays(date, -70), date, branch) } : null), [branch, date])
  const ready = d.data && date && d.data.key === `${branch}|${date}` ? d.data.data : null

  const calc = useMemo(() => {
    if (!ready || !date) return null
    const report = safe(() => buildDailyReport(ready, date, branchNames))
    const products = safe(() => buildProductReport(ready, date))
    const evals: LaunchEval[] = (launches.data ?? []).filter((l) => l.is_active && l.launch_date <= date).map((l) => {
      const r = safe(() => evaluateLaunch(ready, l, date))
      return { launch: l, result: r.v, error: r.err }
    })
    const results = evals.flatMap((e) => (e.result ? [e.result] : []))
    const insights: Safe<Insight[]> = report.v && products.v ? safe(() => buildInsights(report.v!, products.v!, results)) : { v: null, err: null }
    const summary: Safe<string> = report.v && products.v ? safe(() => summaryText(report.v!, products.v!, insights.v ?? [])) : { v: null, err: null }
    return { report, products, evals, insights, summary }
  }, [ready, date, branchNames, launches.data])

  async function copy() {
    const t = calc?.summary.v
    if (!t) { toast('Chưa có nội dung báo cáo để chép', true); return }
    try { await navigator.clipboard.writeText(t); toast('Đã chép báo cáo, dán vào Zalo để gửi') } catch { setCopyText(t) }
  }

  const maxDate = latest.data ?? undefined
  const controls = date && (
    <>
      <div className="row" style={{ gap: 6 }}>
        <button className="mem-btn mem-btn-sm" aria-label="Ngày trước" onClick={() => setDate(addDays(date, -1))}>‹</button>
        <b style={{ minWidth: 60, textAlign: 'center' }}>{weekday(date)}</b>
        <input type="date" className="input" style={{ width: 'auto', minHeight: 36 }} value={date} max={maxDate} aria-label="Chọn ngày"
          onChange={(e) => e.target.value && setDate(maxDate && e.target.value > maxDate ? maxDate : e.target.value)} />
        <button className="mem-btn mem-btn-sm" aria-label="Ngày sau" disabled={!maxDate || date >= maxDate} onClick={() => setDate(addDays(date, 1))}>›</button>
        {maxDate && date < maxDate && <button className="mem-btn mem-btn-sm" onClick={() => setDate(maxDate)}>Mới nhất</button>}
      </div>
      {shops.length > 1 && (
        <div className="chip-row">
          <button className={`chip ${branch === '' ? 'on' : ''}`} onClick={() => setBranch('')}>Tất cả</button>
          {shops.map((b) => <button key={b.id} className={`chip ${branch === b.id ? 'on' : ''}`} onClick={() => setBranch(b.id)}>{b.name}</button>)}
        </div>
      )}
    </>
  )

  let body: ReactNode
  if (latest.loading) body = <Loading />
  else if (latest.error) body = <ErrorBox error={latest.error} retry={latest.reload} />
  else if (!latest.data) body = <Empty title="Chưa có doanh thu nào" hint="Doanh thu theo kênh từ iPOS sẽ tự về mỗi sáng. Khi có số liệu, báo cáo ngày sẽ hiện ở đây." />
  else if (d.error) body = <ErrorBox error={d.error} retry={d.reload} />
  else if (!calc || !date || !ready) body = <Loading />
  else {
    const { report, products, evals, insights } = calc
    const r = report.v
    body = (
      <>
        {!r ? <SectionError title="Tình hình doanh thu" error={report.err} /> : <Overview r={r} onCopy={() => void copy()} canCopy={!!calc.summary.v} />}
        {r && r.hasData && (insights.err ? <SectionError title="Tập trung vào đâu" error={insights.err} /> : insights.v && <InsightList items={insights.v} />)}
        {r && r.hasData && (
          <>
            <SegmentTable title="Kênh bán" first="Kênh" rows={r.channels}
              caption="Chênh lệch = doanh thu kênh hôm nay trừ trung bình 4 ngày cùng thứ trước đó: cho biết kênh nào kéo tổng lên hay xuống. Không gồm B2B." />
            {r.branches.length > 1 && <SegmentTable title="Chi nhánh" first="Chi nhánh" rows={r.branches} />}
            <DayChart r={r} />
          </>
        )}
        {!products.v ? <SectionError title="Sản phẩm" error={products.err} /> : <ProductSection p={products.v} />}
        <Launches data={ready} date={date} launches={launches.data} launchesError={launches.error} evals={evals} reload={launches.reload} canEdit={canEdit} />
      </>
    )
  }

  return (
    <div className="stack">
      <PageHead title="Báo cáo kinh doanh ngày" sub="Doanh thu bán lẻ của một ngày so với hôm trước và cùng thứ các tuần trước: kênh nào, chi nhánh nào, món nào đang kéo lên hay kéo xuống. Số liệu iPOS tự về mỗi sáng." controls={controls} />
      {body}
      {copyText != null && (
        <Modal title="Chép báo cáo" onClose={() => setCopyText(null)}>
          <div className="stack">
            <div className="mem-caption">Trình duyệt không cho chép tự động. Hãy chọn hết đoạn dưới đây và chép (Ctrl+C / giữ để chép).</div>
            <textarea className="input" readOnly rows={12} value={copyText} autoFocus onFocus={(e) => e.currentTarget.select()} />
            <div className="row" style={{ justifyContent: 'flex-end' }}><button className="mem-btn" onClick={() => setCopyText(null)}>Đóng</button></div>
          </div>
        </Modal>
      )}
    </div>
  )
}

/** Thẻ trạng thái + KPI. */
function Overview({ r, onCopy, canCopy }: { r: Report; onCopy: () => void; canCopy: boolean }) {
  const lv = r.hasData ? r.retail.net.level : 'unknown'
  const L = LEVEL[lv]
  const wd = weekday(r.date)
  const p = r.retail.net.pctVsSameWeekdayAvg
  const sentence = !r.hasData
    ? `Chưa có doanh thu ${wd} ${ddmm(r.date)}. Số liệu iPOS có thể chưa về.`
    : `Bán lẻ ${wd} ${ddmm(r.date)}: ${short(r.retail.net.value)}, ${p == null ? 'chưa đủ dữ liệu để so với các tuần trước' : `${signedPct(p)} so với TB 4 ${wd.toLowerCase()} gần nhất`}.`
  const f = r.forecast
  return (
    <>
      <div className="mem-card" style={{ borderLeft: `6px solid ${L.color}` }}>
        <div className="spread" style={{ alignItems: 'center' }}>
          <div className="row" style={{ gap: 14, flexWrap: 'nowrap', minWidth: 0 }}>
            <span style={{ background: L.bg, color: L.color === '#b7c3bd' ? '#5c7069' : L.color, fontWeight: 850, fontSize: 18, padding: '10px 16px', borderRadius: 12, whiteSpace: 'nowrap' }}>{L.label}</span>
            <div style={{ fontSize: 16, fontWeight: 700, minWidth: 0 }}>{sentence}</div>
          </div>
          <button className="mem-btn" onClick={onCopy} disabled={!canCopy} title={canCopy ? 'Chép đoạn tóm tắt để gửi Zalo' : 'Chưa có nội dung tóm tắt'}>Chép báo cáo</button>
        </div>
      </div>
      {r.hasData && (
        <>
          <div className="mem-grid-4">
            <KpiCard label="Doanh thu bán lẻ" cmp={r.retail.net} fmt={short} />
            <KpiCard label="Số đơn" cmp={r.retail.orders} fmt={num} />
            <KpiCard label="Giá trị TB/đơn" cmp={r.retail.aov} fmt={short} />
            <div className="mem-card stack" style={{ gap: 6 }}>
              <span className="mem-caption">Dự báo {f ? `${weekday(f.date)} ${ddmm(f.date)}` : 'ngày mai'}</span>
              <div className="mem-kpi">{f ? short(f.expected) : '—'}</div>
              {f ? <>
                <div className="mem-caption">Khoảng {short(f.low)} – {short(f.high)}</div>
                <div className="mem-caption">{f.basis}</div>
              </> : <div className="mem-caption">Chưa đủ dữ liệu để dự báo.</div>}
            </div>
          </div>
          {r.b2b.net > 0 && (
            <div className="alert" style={{ background: 'var(--mem-blue)' }}>
              <div><b>B2B {short(r.b2b.net)}</b> ({num(r.b2b.orders)} đơn) — không tính vào so sánh bán lẻ ở trên.{r.b2b.avg28 != null && <span className="mem-caption"> TB 28 ngày: {short(r.b2b.avg28)}/ngày.</span>}</div>
            </div>
          )}
        </>
      )}
    </>
  )
}
