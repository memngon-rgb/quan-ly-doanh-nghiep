import { useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../../core/auth'
import type { Range } from '../../core/DateRange'
import { today, vnDate } from '../../core/format'
import { compressImage } from '../../core/image'
import { Empty, ErrorBox, Loading, Modal, errText, useAsync, useToast } from '../../core/ui'
import { PhotoLinks, PhotoPicker, isStore } from './PhotoBits'
import { listAppReviews, saveAppReviews, uploadPhoto, type AppReview } from './api'

export const CHANNELS: { key: string; label: string }[] = [
  { key: 'shopee', label: 'ShopeeFood' }, { key: 'grab', label: 'GrabFood' }, { key: 'be', label: 'Be Food' },
  { key: 'gsm', label: 'Xanh SM' }, { key: 'gmap', label: 'Google Maps' },
]
export const chLabel = (k: string) => CHANNELS.find((c) => c.key === k)?.label ?? k
/** Đánh giá Google chỉ theo dõi ở CN Cửu Long. */
export const GOOGLE = 'gmap'
const hasGoogle = (branchName = '') => /cửu long/i.test(branchName)
export const channelsFor = (branchName?: string, scope?: Scope) => CHANNELS.filter((c) => (c.key !== GOOGLE || hasGoogle(branchName)) && inScope(c.key, scope))
/** Trang Đánh giá chia hai phần: Google Maps và các app giao đồ ăn. */
export type Scope = 'google' | 'food'
export const inScope = (ch: string, scope?: Scope) => !scope || (scope === 'google' ? ch === GOOGLE : ch !== GOOGLE)
/** Phần Google chỉ có ở cửa hàng theo dõi Google (CN Cửu Long). */
export const storesFor = <T extends { name: string }>(list: T[], scope?: Scope) => (scope === 'google' ? list.filter((b) => hasGoogle(b.name)) : list)
const star = (n: number) => n.toFixed(1).replace('.', ',')

/** Điểm Google mới nhất trong kỳ và tổng số đánh giá tăng so với lần ghi đầu kỳ. */
export function googleTrend(rows: AppReview[]) {
  const g = rows.filter((r) => r.channel === GOOGLE && (r.rating != null || r.total_count != null)).sort((a, b) => (a.review_date < b.review_date ? -1 : 1))
  if (!g.length) return null
  const last = g[g.length - 1], first = g[0]
  const totals = g.filter((r) => r.total_count != null)
  const added = totals.length > 1 ? (totals[totals.length - 1].total_count as number) - (totals[0].total_count as number) : null
  return { rating: last.rating ?? null, ratingFrom: first.rating ?? null, total: last.total_count ?? null, added, date: last.review_date }
}

/** Đánh giá khách trên các app giao đồ ăn và Google Maps: mỗi kênh một dòng mỗi ngày. */
export default function AppReviews({ range, scope }: { range: Range; scope?: Scope }) {
  const { branches: all, branchId } = useAuth()
  const branches = storesFor(all.filter(isStore), scope)
  const [writing, setWriting] = useState(false)
  const list = useAsync(() => listAppReviews(branchId, range.from, range.to), [branchId, range.from, range.to])
  const name = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches])
  const rows = (list.data ?? []).filter((r) => inScope(r.channel, scope))
  const good = rows.reduce((s, r) => s + r.good_count, 0)
  const bad = rows.reduce((s, r) => s + r.bad_count, 0)
  const gg = googleTrend(rows)
  const gDelta = gg && gg.rating != null && gg.ratingFrom != null ? Math.round((gg.rating - gg.ratingFrom) * 10) / 10 : 0

  return (
    <div className="stack">
      <div className="spread">
        <span />
        <button className="mem-btn mem-btn-primary" onClick={() => setWriting(true)} disabled={branches.length === 0}>{scope === 'google' ? 'Ghi điểm Google hôm nay' : 'Báo cáo đánh giá hôm nay'}</button>
      </div>
      {rows.length > 0 && scope !== 'google' && (
        <div className="mem-grid-2">
          <div className="mem-card"><div className="mem-caption">Đánh giá tốt trong kỳ</div><div className="mem-kpi">{good}</div></div>
          <div className="mem-card"><div className="mem-caption">Đánh giá chưa tốt trong kỳ</div><div className="mem-kpi" style={{ color: bad ? 'var(--mem-danger)' : undefined }}>{bad}</div></div>
        </div>
      )}
      {gg && scope !== 'food' && (
        <div className="mem-grid-2">
          <div className="mem-card"><div className="mem-caption">Điểm Google Maps (CN Cửu Long, ghi ngày {vnDate(gg.date)})</div>
            <div className="mem-kpi">{gg.rating != null ? `${star(gg.rating)} ★` : '—'}</div>
            {gDelta !== 0 && <div className="mem-caption" style={{ color: gDelta < 0 ? 'var(--mem-danger)' : undefined }}>{gDelta > 0 ? '+' : ''}{star(gDelta)} so với đầu kỳ</div>}</div>
          <div className="mem-card"><div className="mem-caption">Tổng số đánh giá trên Google</div>
            <div className="mem-kpi">{gg.total ?? '—'}</div>
            {gg.added != null && <div className="mem-caption">{gg.added >= 0 ? '+' : ''}{gg.added} trong kỳ</div>}</div>
        </div>
      )}
      {list.loading ? <Loading /> : list.error ? <ErrorBox error={list.error} retry={list.reload} /> : rows.length === 0 ? (
        <Empty title="Chưa có báo cáo đánh giá nào trong khoảng ngày này" hint="Mỗi ngày bấm “Báo cáo đánh giá hôm nay”, chọn kênh nào có đánh giá mới, kênh nào không có." />
      ) : (
        <div className="mem-card">
          <div className="table-wrap"><table className="tbl">
            <thead><tr><th>Ngày</th><th>Cửa hàng</th><th>{scope === 'google' ? 'Điểm Google' : 'Kênh'}</th><th className="num">Tốt</th><th className="num">Chưa tốt</th><th>Nguyên nhân và xử lý</th><th>Sự cố</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{vnDate(r.review_date)}</td><td>{name.get(r.branch_id) ?? '—'}</td><td>{scope === 'google' ? (r.rating != null ? `${star(r.rating)} ★${r.total_count != null ? ` · ${r.total_count} đánh giá` : ''}` : '—') : <>{chLabel(r.channel)}{r.rating != null && <div className="mem-caption">{star(r.rating)} ★{r.total_count != null ? ` · ${r.total_count} đánh giá` : ''}</div>}</>}</td>
                  {r.no_new ? <td colSpan={2} className="mem-caption">Không có đánh giá mới</td> : <><td className="num">{r.good_count}</td><td className="num">{r.bad_count ? <b style={{ color: 'var(--mem-danger)' }}>{r.bad_count}</b> : 0}</td></>}
                  <td style={{ whiteSpace: 'pre-wrap' }}>{r.note || '—'}</td><td style={{ whiteSpace: 'pre-wrap' }}>{r.incident || '—'}</td>
                  <td><PhotoLinks paths={r.photos} /></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      )}
      {writing && <ReviewForm scope={scope} onClose={() => setWriting(false)} onSaved={list.reload} />}
    </div>
  )
}

interface Draft { no_new: boolean; good: string; bad: string; note: string; incident: string; files: File[]; rating: string; total: string }
const blank = (): Draft => ({ no_new: true, good: '', bad: '', note: '', incident: '', files: [], rating: '', total: '' })
const numIn = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')))

function ReviewForm({ scope, onClose, onSaved }: { scope?: Scope; onClose: () => void; onSaved: () => void }) {
  const { branches: all, branchId } = useAuth()
  const branches = storesFor(all.filter(isStore), scope)
  const toast = useToast()
  const [branch, setBranch] = useState(branches.find((b) => b.id === branchId)?.id || branches[0]?.id || '')
  const [date, setDate] = useState(today())
  const [d, setD] = useState<Record<string, Draft>>(() => Object.fromEntries(CHANNELS.map((c) => [c.key, blank()])))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const patch = (k: string, p: Partial<Draft>) => setD((x) => ({ ...x, [k]: { ...x[k], ...p } }))
  const channels = channelsFor(branches.find((b) => b.id === branch)?.name, scope)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!branch) return setErr('Hãy chọn cửa hàng.')
    for (const c of channels) {
      const x = d[c.key]
      const rt = numIn(x.rating), tt = numIn(x.total)
      if (rt != null && !(rt >= 1 && rt <= 5)) return setErr(`${c.label}: điểm sao phải từ 1 đến 5, ví dụ 4,7.`)
      if (tt != null && !(Number.isInteger(tt) && tt >= 0)) return setErr(`${c.label}: tổng số đánh giá phải là số nguyên.`)
      if (!x.no_new && !(Number(x.good) > 0 || Number(x.bad) > 0)) return setErr(`${c.label}: nhập số đánh giá tốt hoặc chưa tốt, hoặc chọn “Không có đánh giá mới”.`)
      if (!x.no_new && Number(x.bad) > 0 && !x.note.trim()) return setErr(`${c.label}: có đánh giá chưa tốt thì cần ghi nguyên nhân và cách xử lý.`)
    }
    setBusy(true); setErr('')
    try {
      const rows: Omit<AppReview, 'id'>[] = []
      for (const c of channels) {
        const x = d[c.key]
        const photos: string[] = []
        for (const f of x.files) photos.push(await uploadPhoto(branch, await compressImage(f)))
        rows.push({
          branch_id: branch, review_date: date, channel: c.key, no_new: x.no_new,
          good_count: x.no_new ? 0 : Math.max(0, Math.round(Number(x.good) || 0)), bad_count: x.no_new ? 0 : Math.max(0, Math.round(Number(x.bad) || 0)),
          note: x.note.trim(), incident: x.incident.trim(), photos: photos.filter(Boolean),
          ...(c.key === GOOGLE ? { rating: numIn(x.rating), total_count: numIn(x.total) } : {}),
        })
      }
      await saveAppReviews(rows)
      toast('Đã lưu báo cáo đánh giá'); onSaved(); onClose()
    } catch (e2) { setErr(errText(e2)) } finally { setBusy(false) }
  }

  return (
    <Modal title={scope === 'google' ? 'Đánh giá Google hôm nay' : scope === 'food' ? 'Báo cáo đánh giá food app' : 'Báo cáo đánh giá food app & Google'} onClose={onClose} wide>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <div className="form-grid">
          {branches.length > 1 && <div className="field"><label htmlFor="ar-br">Cửa hàng</label><select id="ar-br" className="input" value={branch} onChange={(e) => setBranch(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>}
          <div className="field"><label htmlFor="ar-date">Ngày</label><input id="ar-date" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        </div>
        {channels.map((c) => {
          const x = d[c.key]
          return (
            <div key={c.key} className="mem-card stack" style={{ boxShadow: 'none' }}>
              <div className="spread"><b>{c.label}</b>
                <label className="row"><input type="checkbox" checked={x.no_new} onChange={(e) => patch(c.key, { no_new: e.target.checked })} /> Không có đánh giá mới</label></div>
              {c.key === GOOGLE && (
                <div className="form-grid">
                  <div className="field"><label htmlFor="g-rating">Điểm sao đang hiện trên Google</label><input id="g-rating" className="input" inputMode="decimal" placeholder="Ví dụ 4,7" value={x.rating} onChange={(e) => patch(c.key, { rating: e.target.value })} /></div>
                  <div className="field"><label htmlFor="g-total">Tổng số đánh giá trên Google</label><input id="g-total" className="input" inputMode="numeric" placeholder="Ví dụ 312" value={x.total} onChange={(e) => patch(c.key, { total: e.target.value })} /></div>
                </div>
              )}
              {!x.no_new && (
                <>
                  <div className="form-grid">
                    <div className="field"><label htmlFor={`g-${c.key}`}>Số đánh giá tốt</label><input id={`g-${c.key}`} className="input" inputMode="numeric" value={x.good} onChange={(e) => patch(c.key, { good: e.target.value })} /></div>
                    <div className="field"><label htmlFor={`b-${c.key}`}>Số đánh giá chưa tốt</label><input id={`b-${c.key}`} className="input" inputMode="numeric" value={x.bad} onChange={(e) => patch(c.key, { bad: e.target.value })} /></div>
                  </div>
                  <div className="field"><label htmlFor={`n-${c.key}`}>Nguyên nhân và cách xử lý (bắt buộc nếu có đánh giá chưa tốt)</label><textarea id={`n-${c.key}`} className="input" rows={2} value={x.note} onChange={(e) => patch(c.key, { note: e.target.value })} /></div>
                  <div className="field"><label htmlFor={`i-${c.key}`}>Sự cố (nếu có)</label><textarea id={`i-${c.key}`} className="input" rows={2} value={x.incident} onChange={(e) => patch(c.key, { incident: e.target.value })} /></div>
                  <PhotoPicker files={x.files} onChange={(f) => patch(c.key, { files: f })} label="Ảnh chụp đánh giá" />
                </>
              )}
            </div>
          )
        })}
        <div className="mem-caption">Gửi lại cùng cửa hàng, ngày và kênh thì dòng cũ được ghi đè.</div>
        {err && <div className="alert bad" role="alert">{err}</div>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="mem-btn" onClick={onClose}>Hủy</button>
          <button className="mem-btn mem-btn-primary" disabled={busy}>{busy ? 'Đang lưu...' : 'Lưu báo cáo'}</button>
        </div>
      </form>
    </Modal>
  )
}
