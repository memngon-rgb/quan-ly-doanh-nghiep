import { useMemo, useState, type ReactNode } from 'react'
import { monthLabel, num, pct, shiftMonth, short, thisMonth } from '../../core/format'
import { Empty } from '../../core/ui'
import { FLOW_METRICS, PLATFORMS, change, engagementRate, monthTable, platformOf, trend, type FlowKey, type MonthStat } from './logic'
import type { SocialData } from './SocialHub'

const dash = (v: number | null | undefined) => (v == null ? '—' : num(v))

/** Mũi tên thay đổi: xanh khi tăng, đỏ khi giảm. */
function Delta({ v, points }: { v: number | null; points?: boolean }) {
  if (v == null || !Number.isFinite(v)) return <span className="mem-caption">chưa so được</span>
  const up = v >= 0
  const txt = points ? `${up ? '+' : ''}${(v * 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} điểm` : `${up ? '+' : ''}${pct(v)}`
  return <span className="mem-caption" style={{ color: v === 0 ? undefined : up ? 'var(--mem-green)' : 'var(--mem-danger)', fontWeight: 700 }}>{up ? '▲' : '▼'} {txt}</span>
}

/** So sánh công bằng khi số ngày có số liệu khác nhau: so trung bình mỗi ngày. */
function flowChange(cur: MonthStat, prev: MonthStat, k: FlowKey) {
  const c = cur.flows[k]; const p = prev.flows[k]
  if (c == null || p == null || !cur.coveredDays || !prev.coveredDays) return null
  return change(c / cur.coveredDays, p / prev.coveredDays)
}

type TrendKey = 'followers' | FlowKey | 'er'

export default function SocialOverview({ data, month, setMonth, goAccounts, goEntries, canEdit }: {
  data: SocialData; month: string; setMonth: (m: string) => void; goAccounts: () => void; goEntries: () => void; canEdit: boolean
}) {
  const [plat, setPlat] = useState('')
  const [tk, setTk] = useState<TrendKey>('reach')
  const accounts = useMemo(() => data.accounts.filter((a) => a.is_active && (!plat || a.platform === plat)), [data.accounts, plat])
  const table = useMemo(() => monthTable(accounts, data.stats, month), [accounts, data.stats, month])
  const tr = useMemo(() => trend(accounts, data.stats, month), [accounts, data.stats, month])
  const usedPlatforms = PLATFORMS.filter((p) => data.accounts.some((a) => a.is_active && a.platform === p.key))

  if (!data.accounts.length) {
    return <Empty title="Chưa có kênh social nào" hint="Thêm các kênh đang chạy (Fanpage, Instagram, TikTok...) trước, rồi nhập số liệu theo tuần hoặc tháng."
      action={canEdit ? <button className="mem-btn mem-btn-primary" onClick={goAccounts}>Thêm kênh</button> : undefined} />
  }

  const { cur, prev } = table.total
  const erCur = engagementRate(cur.flows); const erPrev = engagementRate(prev.flows)
  const partial = cur.coveredDays > 0 && cur.coveredDays < cur.monthDays
  const noData = cur.coveredDays === 0 && cur.followers == null
  const perPost = (s: MonthStat) => (s.flows.engagements != null && s.flows.posts ? s.flows.engagements / s.flows.posts : null)

  const tVal = (s: MonthStat) => (tk === 'followers' ? s.followers : tk === 'er' ? engagementRate(s.flows) : s.flows[tk])
  const tMax = Math.max(0, ...tr.map((t) => tVal(t.stat) ?? 0))
  const tFmt = (v: number | null) => (v == null ? '' : tk === 'er' ? pct(v) : short(v))

  const card = (label: string, value: string, delta: ReactNode, sub?: string) => (
    <div className="mem-card"><div className="mem-caption">{label}</div><div className="mem-kpi">{value}</div><div>{delta}</div>{sub && <div className="mem-caption">{sub}</div>}</div>
  )

  return (
    <div className="stack">
      <div className="spread">
        <div className="row">
          <button className="mem-btn mem-btn-sm" aria-label="Tháng trước" onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
          <b style={{ minWidth: 120, textAlign: 'center' }}>{monthLabel(month)}</b>
          <button className="mem-btn mem-btn-sm" aria-label="Tháng sau" disabled={month >= thisMonth()} onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
        </div>
        {usedPlatforms.length > 1 && (
          <div className="chip-row">
            <button className={`chip ${plat === '' ? 'on' : ''}`} onClick={() => setPlat('')}>Tất cả</button>
            {usedPlatforms.map((p) => <button key={p.key} className={`chip ${plat === p.key ? 'on' : ''}`} onClick={() => setPlat(p.key)}>{p.label}</button>)}
          </div>
        )}
      </div>

      {noData ? (
        <Empty title={`Chưa có số liệu ${monthLabel(month).toLowerCase()}`} hint="Nhập số liệu theo tuần hoặc theo tháng ở tab Số liệu (hoặc nhập cả loạt từ file Excel)."
          action={canEdit ? <button className="mem-btn mem-btn-primary" onClick={goEntries}>Nhập số liệu</button> : undefined} />
      ) : (
        <>
          {partial && <div className="alert"><div>Tháng này mới có số liệu <b>{cur.coveredDays} ngày</b>. Phần trăm thay đổi so theo <b>trung bình mỗi ngày</b> với tháng trước để không bị lệch.</div></div>}
          <div className="mem-grid-4">
            {card('Người theo dõi', dash(cur.followers), cur.growth != null ? <span className="mem-caption" style={{ color: cur.growth >= 0 ? 'var(--mem-green)' : 'var(--mem-danger)', fontWeight: 700 }}>{cur.growth >= 0 ? '+' : ''}{num(cur.growth)} trong tháng</span> : <span className="mem-caption">chưa so được</span>,
              prev.growth != null && cur.growth != null ? `Tháng trước ${prev.growth >= 0 ? '+' : ''}${num(prev.growth)}` : undefined)}
            {card('Tiếp cận', dash(cur.flows.reach), <Delta v={flowChange(cur, prev, 'reach')} />)}
            {card('Tương tác', dash(cur.flows.engagements), <Delta v={flowChange(cur, prev, 'engagements')} />)}
            {card('Tỉ lệ tương tác', erCur == null ? '—' : pct(erCur), <Delta v={erCur != null && erPrev != null ? erCur - erPrev : null} points />, 'Tương tác / tiếp cận')}
          </div>
          <div className="mem-grid-4">
            {card('Lượt xem', dash(cur.flows.views), <Delta v={flowChange(cur, prev, 'views')} />)}
            {card('Bài đăng', dash(cur.flows.posts), <Delta v={flowChange(cur, prev, 'posts')} />, perPost(cur) != null ? `${num(perPost(cur)!)} tương tác/bài` : undefined)}
            {card('Lượt nhấp', dash(cur.flows.clicks), <Delta v={flowChange(cur, prev, 'clicks')} />)}
            {card('Tin nhắn', dash(cur.flows.messages), <Delta v={flowChange(cur, prev, 'messages')} />)}
          </div>

          <div className="mem-card stack">
            <div className="section-title">Theo kênh · {monthLabel(month)}</div>
            <div className="table-wrap"><table className="tbl">
              <thead><tr><th>Kênh</th><th className="num">Người theo dõi</th><th className="num">Tăng ròng</th>
                {FLOW_METRICS.map((m) => <th key={m.key} className="num">{m.label}</th>)}
                <th className="num">Tỉ lệ TT</th><th className="num">TT/bài</th><th className="num">Ngày có số</th></tr></thead>
              <tbody>
                {table.rows.map(({ account: a, cur: c }) => {
                  const er = engagementRate(c.flows)
                  return (
                    <tr key={a.id}>
                      <td><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: platformOf(a.platform).color, marginRight: 6 }} />
                        <b>{a.name}</b><div className="mem-caption">{platformOf(a.platform).label}</div></td>
                      <td className="num">{dash(c.followers)}</td>
                      <td className="num" style={{ color: c.growth == null || c.growth === 0 ? undefined : c.growth > 0 ? 'var(--mem-green)' : 'var(--mem-danger)' }}>{c.growth == null ? '—' : `${c.growth > 0 ? '+' : ''}${num(c.growth)}`}</td>
                      {FLOW_METRICS.map((m) => <td key={m.key} className="num">{dash(c.flows[m.key])}</td>)}
                      <td className="num">{er == null ? '—' : pct(er)}</td>
                      <td className="num">{perPost(c) == null ? '—' : num(perPost(c)!)}</td>
                      <td className="num">{c.coveredDays ? `${Math.min(c.coveredDays, c.monthDays)}/${c.monthDays}` : <span className="mem-tag mem-tag-warning">Chưa nhập</span>}</td>
                    </tr>
                  )
                })}
                {table.rows.length > 1 && (
                  <tr style={{ fontWeight: 800 }}>
                    <td>Tổng</td><td className="num">{dash(cur.followers)}</td><td className="num">{cur.growth == null ? '—' : `${cur.growth > 0 ? '+' : ''}${num(cur.growth)}`}</td>
                    {FLOW_METRICS.map((m) => <td key={m.key} className="num">{dash(cur.flows[m.key])}</td>)}
                    <td className="num">{erCur == null ? '—' : pct(erCur)}</td><td className="num">{perPost(cur) == null ? '—' : num(perPost(cur)!)}</td><td />
                  </tr>
                )}
              </tbody>
            </table></div>
            <div className="mem-caption">Mỗi kỳ được tính vào tháng chứa ngày cuối kỳ. Tăng ròng = người theo dõi cuối tháng trừ cuối tháng trước. Tổng người theo dõi là cộng các kênh (một người theo dõi nhiều kênh vẫn bị đếm nhiều lần).</div>
          </div>
        </>
      )}

      <div className="mem-card stack">
        <div className="spread"><div className="section-title">Xu hướng 6 tháng</div>
          <div className="chip-row">
            {([['followers', 'Người theo dõi'], ['reach', 'Tiếp cận'], ['views', 'Lượt xem'], ['engagements', 'Tương tác'], ['er', 'Tỉ lệ TT'], ['messages', 'Tin nhắn']] as [TrendKey, string][]).map(([k, l]) =>
              <button key={k} className={`chip ${tk === k ? 'on' : ''}`} onClick={() => setTk(k)}>{l}</button>)}
          </div></div>
        <div className="bars" role="img" aria-label={`Xu hướng 6 tháng đến ${monthLabel(month)}`}>
          {tr.map((t) => {
            const v = tVal(t.stat)
            return (
              <div key={t.month} className="col" title={`${monthLabel(t.month)}: ${v == null ? 'chưa có số' : tk === 'er' ? pct(v) : num(v)}`}>
                <span className="x" style={{ fontWeight: 700, color: 'var(--mem-text, inherit)' }}>{tFmt(v)}</span>
                <div className="pair"><div className="b rev" style={{ width: '60%', maxWidth: 36, height: v && tMax ? `${(v / tMax) * 100}%` : 0, opacity: t.month === month ? 1 : 0.55 }} /></div>
                <span className="x">{`T${Number(t.month.slice(5))}`}</span>
              </div>
            )
          })}
        </div>
        <div className="mem-caption">Tháng chưa đủ ngày có số liệu sẽ thấp hơn thực tế. Xem cột “Ngày có số” để biết mức đầy đủ.</div>
      </div>
    </div>
  )
}
