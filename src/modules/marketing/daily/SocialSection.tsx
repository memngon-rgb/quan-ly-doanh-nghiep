import { useState } from 'react'
import { num, short } from '../../../core/format'
import { C_CUR, C_PREV, Legend, ticks, useWidth } from './charts'
import { ddmm, signedPct, toneColor } from './Launches'
import type { Level, Period, PostVerdict, SocialReport, SocialWeek } from './types'

const LV: Record<Level, string> = { alarm: 'var(--mem-danger)', watch: '#d59a32', ok: '#3b9260', good: 'var(--mem-green)', unknown: '#b7c3bd' }
const VERDICT: Record<PostVerdict, { label: string; cls: string }> = {
  good: { label: 'Tốt', cls: 'mem-tag-success' }, ok: { label: 'Bình thường', cls: 'mem-tag-neutral' },
  weak: { label: 'Yếu', cls: 'mem-tag-warning' }, unknown: { label: 'Chưa đủ số', cls: 'mem-tag-neutral' },
}
const C_LINE = '#c2410c'
const cnt = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1).replace('.', ',')}tr` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : String(Math.round(v)))
const sp = (v: number | null) => (v == null ? '—' : signedPct(v))

/** Cột = lượt xem social mỗi tuần; đường = bán lẻ TB/ngày của tuần đó (trục phải; tuần đang chạy không bị tụt giả). Tuần chưa nhập số social để trống, có gạch. */
function WeekCombo({ weeks, period }: { weeks: SocialWeek[]; period: Period }) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const H = 220, padL = 44, padR = 48, padT = 14, padB = 22, ph = H - padT - padB
  const vt = ticks(Math.max(0, ...weeks.map((x) => x.views ?? 0)))
  const perDay = (wk: SocialWeek) => (wk.retailDays > 0 ? wk.retail / wk.retailDays : 0)
  const rt = ticks(Math.max(0, ...weeks.map(perDay)))
  const vTop = vt[vt.length - 1] || 1, rTop = rt[rt.length - 1] || 1
  const n = weeks.length, pw = Math.max(1, w - padL - padR), slot = pw / Math.max(1, n), bw = Math.min(34, slot * 0.55)
  const x = (i: number) => padL + slot * i + slot / 2
  const yv = (v: number) => padT + ph - (v / vTop) * ph
  const yr = (v: number) => padT + ph - (v / rTop) * ph
  const pts = weeks.map((wk, i) => (wk.retailDays > 0 ? `${x(i)},${yr(perDay(wk))}` : null)).filter(Boolean).join(' ')
  const cur = weeks.findIndex((wk) => period.to >= wk.weekStart && period.to <= addDays6(wk.weekStart))
  const h = hover ?? (cur >= 0 ? cur : n - 1)
  const hw = weeks[h]
  return (
    <div>
      <div className="mem-caption" style={{ minHeight: 18, fontSize: 12.5 }}>
        {hw && <><b>Tuần {hw.label}</b>: {hw.views == null ? 'chưa có số social' : <>{num(hw.posts ?? 0)} bài · {cnt(hw.views)} lượt xem · {cnt(hw.engagement ?? 0)} tương tác</>}
          {' · '}bán lẻ {short(hw.retail)}{hw.retailDays > 0 ? ` (TB ${short(hw.retail / hw.retailDays)}/ngày${hw.retailDays < 7 ? `, ${hw.retailDays} ngày` : ''})` : ''}</>}
      </div>
      <div ref={ref} style={{ width: '100%' }}>
        {w > 0 && (
          <svg width={w} height={H} role="img" aria-label="Lượt xem social và doanh thu bán lẻ theo tuần" onMouseLeave={() => setHover(null)}>
            <defs><pattern id="soc-na" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#d6ddd8" strokeWidth="2" /></pattern></defs>
            {vt.map((t) => <g key={t}><line x1={padL} x2={w - padR} y1={yv(t)} y2={yv(t)} stroke="#eef1ee" /><text x={padL - 6} y={yv(t) + 4} fontSize="10.5" textAnchor="end" fill="#6b7d76">{cnt(t)}</text></g>)}
            {rt.map((t) => <text key={t} x={w - padR + 6} y={yr(t) + 4} fontSize="10.5" fill={C_LINE}>{short(t)}</text>)}
            {weeks.map((wk, i) => (
              <g key={wk.weekStart} onMouseEnter={() => setHover(i)}>
                <rect x={padL + slot * i} y={padT} width={slot} height={ph} fill={i === h ? '#f3f6f2' : 'transparent'} />
                {wk.views == null
                  ? <rect x={x(i) - bw / 2} y={padT + ph * 0.55} width={bw} height={ph * 0.45} fill="url(#soc-na)" />
                  : <rect x={x(i) - bw / 2} y={yv(wk.views)} width={bw} height={Math.max(0, padT + ph - yv(wk.views))} rx="2" fill={i === cur ? C_CUR : C_PREV} />}
                <text x={x(i)} y={H - 6} fontSize="10.5" textAnchor="middle" fill={i === cur ? '#17302d' : '#6b7d76'} fontWeight={i === cur ? 700 : 400}>{wk.label}</text>
              </g>
            ))}
            {pts && <polyline points={pts} fill="none" stroke={C_LINE} strokeWidth="2" />}
            {weeks.map((wk, i) => wk.retailDays > 0 && <circle key={i} cx={x(i)} cy={yr(perDay(wk))} r={i === h ? 4 : 2.5} fill={C_LINE} />)}
          </svg>
        )}
      </div>
    </div>
  )
}
function addDays6(d: string): string {
  const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + 6); return t.toISOString().slice(0, 10)
}

type PostTab = 'top' | 'weak'

/** Social ↔ doanh thu: tổng kỳ, theo nền tảng, 12 tuần, từng bài (tốt / yếu so trung vị). */
export default function SocialSection({ s, period }: { s: SocialReport; period: Period }) {
  const [tab, setTab] = useState<PostTab>('top')
  const head = (
    <div className="rp-ch-head">
      <div className="section-title">Social ↔ doanh thu
        {s.firstPost && <span className="mem-caption" style={{ fontWeight: 500 }}> · số social {ddmm(s.firstPost)}–{ddmm(s.lastPost!)}</span>}
      </div>
      <Legend items={[{ label: 'Lượt xem / tuần', color: C_PREV, kind: 'bar' }, { label: 'Bán lẻ TB/ngày', color: C_LINE, kind: 'line' }]} />
    </div>
  )
  if (!s.hasData) {
    return (
      <div className="mem-card stack" style={{ gap: 6 }}>
        <div className="section-title">Social ↔ doanh thu</div>
        <div className="mem-caption" style={{ fontSize: 12.5 }}>Chưa có số bài đăng. Nhập file bài đăng Metricool ở Marketing → Social media → Bài đăng (cần chạy migration 0051).</div>
      </div>
    )
  }
  const noPeriodData = !s.lastPost || s.lastPost < period.from || (s.firstPost != null && s.firstPost > period.to)
  const P = s.period
  const list = (tab === 'top' ? s.posts : s.posts.filter((r) => r.verdict === 'weak').sort((a, b) => (a.viewsVsMedian ?? 9) - (b.viewsVsMedian ?? 9))).slice(0, 8)
  const weakN = s.posts.filter((r) => r.verdict === 'weak').length
  return (
    <div className="mem-card stack" style={{ gap: 8 }}>
      {head}
      <div className="mem-caption" style={{ fontSize: 12.5 }}><b style={{ color: '#17302d' }}>Đối chiếu:</b> {s.verdict}</div>
      {noPeriodData ? (
        <div className="mem-caption" style={{ fontSize: 12.5, background: '#fff5e5', padding: '6px 10px', borderRadius: 8 }}>
          Chưa có số social cho {period.label} (đã nhập đến {s.lastPost ? ddmm(s.lastPost) : '—'}). Nhập thêm ở Social media → Bài đăng.
        </div>
      ) : (
        <div className="kpi-strip">
          <div><div className="mem-caption">Bài đăng</div><b className="rp-kv">{num(P.posts)}</b><div className="mem-caption">{period.prevLabel} {num(P.prevPosts)}</div></div>
          <div><div className="mem-caption"><span className="rp-dot" style={{ background: LV[P.level] }} /> Lượt xem</div><b className="rp-kv">{cnt(P.views)}</b>
            <div className="mem-caption"><b style={{ color: toneColor(P.pctViews) }}>{sp(P.pctViews)}</b> so {period.prevLabel}</div></div>
          <div><div className="mem-caption">Tương tác</div><b className="rp-kv">{cnt(P.engagement)}</b>
            <div className="mem-caption">{P.views > 0 ? `${((P.engagement / P.views) * 100).toFixed(1).replace('.', ',')}% lượt xem` : '—'}</div></div>
          <div title="Đặt cạnh để so chiều biến động, không phải do social gây ra"><div className="mem-caption">Bán lẻ cùng kỳ</div>
            <b className="rp-kv" style={{ color: toneColor(s.retailPct) }}>{sp(s.retailPct)}</b><div className="mem-caption">TB/ngày so {period.prevLabel}</div></div>
        </div>
      )}
      {s.weeks.length > 1 && <WeekCombo weeks={s.weeks} period={period} />}
      {!noPeriodData && (
        <div className="mem-grid-2" style={{ gap: 12, alignItems: 'start' }}>
          <div className="table-wrap"><table className="tbl keep">
            <thead><tr><th>Nền tảng</th><th className="num">Bài</th><th className="num">Lượt xem</th><th className="num">vs kỳ trước</th><th className="num">Tương tác</th></tr></thead>
            <tbody>{s.platforms.map((r) => (
              <tr key={r.platform} title={`${period.prevLabel}: ${num(r.prevPosts)} bài · ${cnt(r.prevViews)} lượt xem`}>
                <td style={{ whiteSpace: 'nowrap' }}><span className="rp-dot" style={{ background: LV[r.level] }} /> <b>{r.platform}</b></td>
                <td className="num">{num(r.posts)}</td>
                <td className="num">{cnt(r.views)}</td>
                <td className="num" style={{ color: toneColor(r.pctViews), fontWeight: 700 }}>{sp(r.pctViews)}</td>
                <td className="num">{cnt(r.engagement)}</td>
              </tr>
            ))}</tbody>
          </table></div>
          <div className="stack" style={{ gap: 4 }}>
            <div className="seg rp-seg-sm" role="tablist" aria-label="Lọc bài">
              <button role="tab" aria-selected={tab === 'top'} className={tab === 'top' ? 'on' : ''} onClick={() => setTab('top')}>Xem nhiều</button>
              <button role="tab" aria-selected={tab === 'weak'} className={tab === 'weak' ? 'on' : ''} onClick={() => setTab('weak')}>Yếu ({weakN})</button>
            </div>
            {!list.length ? <div className="mem-caption" style={{ padding: '6px 0' }}>Không có bài nào.</div> : (
              <div className="table-wrap"><table className="tbl keep">
                <thead><tr><th>Bài</th><th className="num">Xem</th><th className="num" title="So trung vị lượt xem cùng nền tảng + định dạng, 90 ngày">× TV</th><th>Đánh giá</th>
                  <th className="num" title="Bán lẻ 3 ngày sau bài so với đúng 3 ngày đó tuần trước. Chỉ là tương quan.">DT 3 ngày</th></tr></thead>
                <tbody>{list.map((r, i) => (
                  <tr key={r.post.id ?? i} title={r.post.title}>
                    <td style={{ maxWidth: 260 }}>
                      <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        <span className="mem-caption">{ddmm(r.post.post_date)} · {r.post.platform} {r.post.format}</span>{' '}
                        {r.post.url ? <a href={r.post.url} target="_blank" rel="noreferrer">{r.post.title || '(không mô tả)'}</a> : (r.post.title || '(không mô tả)')}
                      </div>
                    </td>
                    <td className="num">{r.post.views == null ? '—' : cnt(r.post.views)}</td>
                    <td className="num">{r.viewsVsMedian == null ? '—' : `${r.viewsVsMedian.toFixed(1).replace('.', ',')}×`}</td>
                    <td><span className={`mem-tag ${VERDICT[r.verdict].cls}`}>{VERDICT[r.verdict].label}</span></td>
                    <td className="num" style={{ color: toneColor(r.revLift3) }}>{sp(r.revLift3)}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
