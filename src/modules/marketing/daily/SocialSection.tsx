import { useState } from 'react'
import { num, short } from '../../../core/format'
import { C_CUR, C_PREV, GroupBars, Legend, type BarGroup } from './charts'
import { ddmm, signedPct, toneColor } from './Launches'
import type { Level, Period, PostVerdict, SocialReport, SocialWeek } from './types'

const LV: Record<Level, string> = { alarm: 'var(--mem-danger)', watch: '#d59a32', ok: '#3b9260', good: 'var(--mem-green)', unknown: '#b7c3bd' }
const VERDICT: Record<PostVerdict, { label: string; cls: string }> = {
  good: { label: 'Tốt', cls: 'mem-tag-success' }, ok: { label: 'Bình thường', cls: 'mem-tag-neutral' },
  weak: { label: 'Yếu', cls: 'mem-tag-warning' }, unknown: { label: 'Chưa đủ số', cls: 'mem-tag-neutral' },
}
const cnt = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1).replace('.', ',')}tr` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : String(Math.round(v)))
const sp = (v: number | null) => (v == null ? '—' : signedPct(v))

/** Hai biểu đồ cột cùng trục tuần: lượt xem social và bán lẻ TB/ngày (TB để tuần đang chạy không bị tụt giả). Tuần chưa nhập số social có gạch chéo. */
function WeekBars({ weeks, period }: { weeks: SocialWeek[]; period: Period }) {
  const isCur = (wk: SocialWeek) => period.to >= wk.weekStart && period.to <= addDays6(wk.weekStart)
  const base = (wk: SocialWeek) => ({ key: wk.weekStart, label: wk.label, hl: isCur(wk), showTop: true })
  const color = (wk: SocialWeek) => (isCur(wk) ? C_CUR : C_PREV)
  const views: BarGroup[] = weeks.map((wk) => ({
    ...base(wk), na: wk.views == null, bars: [{ v: wk.views, color: color(wk) }], top: wk.views == null ? undefined : cnt(wk.views),
    info: <><b>Lượt xem · tuần {wk.label}</b>: {wk.views == null ? <span className="m">chưa có số social</span>
      : <>{cnt(wk.views)} <span className="m">· {num(wk.posts ?? 0)} bài · {cnt(wk.engagement ?? 0)} tương tác</span></>}</>,
  }))
  const retail: BarGroup[] = weeks.map((wk) => {
    const v = wk.retailDays > 0 ? wk.retail / wk.retailDays : null
    return {
      ...base(wk), na: v == null, bars: [{ v, color: color(wk) }], top: v == null ? undefined : short(v),
      info: <><b>Bán lẻ TB/ngày · tuần {wk.label}</b>: {v == null ? <span className="m">chưa có số</span>
        : <>{short(v)} <span className="m">· tổng {short(wk.retail)}{wk.retailDays < 7 ? `, ${wk.retailDays} ngày` : ''}</span></>}</>,
    }
  })
  return (
    <div className="stack" style={{ gap: 6 }}>
      <GroupBars groups={views} height={160} fmt={cnt} ariaLabel="Lượt xem social theo tuần" />
      <GroupBars groups={retail} height={160} ariaLabel="Bán lẻ trung bình mỗi ngày theo tuần" />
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
      <Legend items={[{ label: 'Tuần đang xem', color: C_CUR }, { label: 'Tuần khác', color: C_PREV }]} />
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
      {s.weeks.length > 1 && <WeekBars weeks={s.weeks} period={period} />}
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
