import { useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../../core/auth'
import type { Range } from '../../core/DateRange'
import { addDays, today, vnDate } from '../../core/format'
import { compressImage } from '../../core/image'
import { Empty, ErrorBox, Loading, Modal, errText, useAsync, useToast } from '../../core/ui'
import { chLabel, channelsFor, inScope, storesFor, type Scope } from './AppReviews'
import { PhotoLinks, PhotoPicker, isStore } from './PhotoBits'
import { deleteCustomerReview, listCustomerReviews, saveCustomerReview, uploadPhoto, type CustomerReview } from './api'

/** Bốn nhóm vấn đề lớn và các vấn đề cụ thể hay gặp trong từng nhóm. */
export const GROUPS: { key: string; label: string; issues: string[] }[] = [
  { key: 'san_pham', label: 'Sản phẩm', issues: ['Vị chưa ngon', 'Lượng ít', 'Nguội, không nóng', 'Không tươi, có dị vật', 'Giá chưa hợp lý'] },
  { key: 'dich_vu', label: 'Dịch vụ', issues: ['Chờ lâu', 'Đóng gói, bao bì', 'Quán chưa sạch', 'Khuyến mãi, thanh toán'] },
  { key: 'van_hanh', label: 'Vận hành', issues: ['Sai món', 'Thiếu món, thiếu dụng cụ', 'Hết món', 'Giao trễ'] },
  { key: 'con_nguoi', label: 'Con người', issues: ['Thái độ nhân viên', 'Tư vấn sai', 'Tính tiền sai'] },
]
const gLabel = (k: string) => GROUPS.find((g) => g.key === k)?.label ?? k
const groupOf = (issue: string) => GROUPS.find((g) => g.issues.includes(issue))?.key
export const isBad = (r: { stars: number }) => r.stars <= 3

/** Thứ Hai của tuần chứa ngày s (YYYY-MM-DD). */
const monday = (s: string) => { const d = new Date(`${s}T00:00:00`); return addDays(s, -((d.getDay() + 6) % 7)) }
const short = (s: string) => vnDate(s).slice(0, 5)
const periodOf = (s: string, by: 'week' | 'month') => (by === 'week' ? monday(s) : s.slice(0, 7))
const periodLabel = (k: string, by: 'week' | 'month') => (by === 'week' ? `Tuần ${short(k)} – ${short(addDays(k, 6))}` : `Tháng ${k.slice(5)}/${k.slice(0, 4)}`)

/** Đếm đánh giá chưa tốt theo nhóm, vấn đề hay gặp và nhóm được khen. Dùng cả ở Tổng quan cửa hàng. */
export function summarize(rows: CustomerReview[]) {
  const bad = rows.filter(isBad)
  const byGroup = GROUPS.map((g) => {
    const list = bad.filter((r) => r.groups.includes(g.key))
    const counts = new Map<string, number>()
    for (const r of list) for (const i of r.issues) if (groupOf(i) === g.key) counts.set(i, (counts.get(i) ?? 0) + 1)
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
    const praise = rows.filter((r) => !isBad(r) && r.groups.includes(g.key)).length
    return { ...g, count: list.length, top, praise }
  })
  const avg = rows.length ? rows.reduce((s, r) => s + r.stars, 0) / rows.length : 0
  const worst = [...byGroup].sort((a, b) => b.count - a.count)[0]
  return { total: rows.length, bad: bad.length, avg, byGroup, worst: worst?.count ? worst : null }
}

/** Đánh giá khách: ghi từng đánh giá, gắn nhóm vấn đề, tổng hợp theo tuần hoặc tháng. */
export default function CustomerReviews({ range, scope }: { range: Range; scope?: Scope }) {
  const { branches: all, branchId, can } = useAuth()
  const branches = storesFor(all.filter(isStore), scope)
  const canWrite = can('store.review')
  const toast = useToast()
  const list = useAsync(() => listCustomerReviews(branchId, range.from, range.to), [branchId, range.from, range.to])
  const [editing, setEditing] = useState<CustomerReview | 'new' | null>(null)
  const [by, setBy] = useState<'week' | 'month'>('week')
  const [filter, setFilter] = useState('')
  const rows = useMemo(() => (list.data ?? []).filter((r) => inScope(r.channel, scope)), [list.data, scope])
  const sum = useMemo(() => summarize(rows), [rows])
  const periods = useMemo(() => {
    const m = new Map<string, CustomerReview[]>()
    for (const r of rows) { const k = periodOf(r.review_date, by); m.set(k, [...(m.get(k) ?? []), r]) }
    return [...m.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([k, rs]) => ({ k, total: rs.length, avg: rs.reduce((s, r) => s + r.stars, 0) / rs.length, bad: rs.filter(isBad), }))
  }, [rows, by])
  const name = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches])
  const shown = filter ? rows.filter((r) => isBad(r) && r.groups.includes(filter)) : rows

  async function remove(r: CustomerReview) {
    if (!window.confirm(`Xóa đánh giá ngày ${vnDate(r.review_date)} (${r.stars} sao)?`)) return
    try { await deleteCustomerReview(r.id); toast('Đã xóa'); list.reload() } catch (e) { toast(errText(e), true) }
  }

  return (
    <div className="stack">
      <div className="spread">
        <span className="mem-caption">Đánh giá từ 3 sao trở xuống được tính là chưa tốt. Đánh giá 4–5 sao có thể gắn nhóm khách khen.</span>
        {canWrite && <button className="mem-btn mem-btn-primary" onClick={() => setEditing('new')} disabled={branches.length === 0}>Ghi đánh giá khách</button>}
      </div>

      {list.loading ? <Loading /> : list.error ? <ErrorBox error={list.error} retry={list.reload} /> : rows.length === 0 ? (
        <Empty title="Chưa ghi đánh giá khách nào trong khoảng ngày này" hint={`Mỗi khi có đánh giá mới trên ${scope === 'google' ? 'Google' : scope === 'food' ? 'app giao đồ ăn' : 'Google hay app giao đồ ăn'}, bấm “Ghi đánh giá khách”, chép nội dung và chọn nhóm vấn đề.`} />
      ) : (
        <>
          <div className="mem-grid-4">
            <div className="mem-card"><div className="mem-caption">Đánh giá đã ghi</div><div className="mem-kpi">{sum.total}</div></div>
            <div className="mem-card"><div className="mem-caption">Sao trung bình</div><div className="mem-kpi">{sum.avg.toFixed(1).replace('.', ',')} ★</div></div>
            <div className="mem-card"><div className="mem-caption">Chưa tốt (≤ 3 sao)</div><div className="mem-kpi" style={{ color: sum.bad ? 'var(--mem-danger)' : undefined }}>{sum.bad}</div>
              {sum.total > 0 && <div className="mem-caption">{Math.round((sum.bad / sum.total) * 100)}% số đánh giá</div>}</div>
            <div className="mem-card"><div className="mem-caption">Nhóm bị chê nhiều nhất</div><div className="mem-kpi">{sum.worst ? sum.worst.label : '—'}</div>
              {sum.worst && <div className="mem-caption">{sum.worst.count} đánh giá</div>}</div>
          </div>

          <div className="mem-card stack">
            <div className="section-title">Vấn đề theo nhóm</div>
            <div className="table-wrap"><table className="tbl">
              <thead><tr><th>Nhóm</th><th className="num">Bị chê</th><th className="num">% số chê</th><th>Vấn đề hay gặp</th><th className="num">Được khen</th></tr></thead>
              <tbody>{sum.byGroup.map((g) => (
                <tr key={g.key} onClick={() => setFilter(filter === g.key ? '' : g.key)} style={{ cursor: 'pointer', background: filter === g.key ? 'var(--mem-bg-soft, #eef4ee)' : undefined }}>
                  <td><b>{g.label}</b></td>
                  <td className="num">{g.count ? <b style={{ color: 'var(--mem-danger)' }}>{g.count}</b> : 0}</td>
                  <td className="num">{sum.bad ? `${Math.round((g.count / sum.bad) * 100)}%` : '—'}</td>
                  <td>{g.top.length ? g.top.map(([i, n]) => `${i} (${n})`).join(' · ') : '—'}</td>
                  <td className="num">{g.praise || '—'}</td>
                </tr>
              ))}</tbody>
            </table></div>
            <div className="mem-caption">Một đánh giá có thể thuộc nhiều nhóm. Bấm vào một nhóm để lọc danh sách bên dưới.</div>
          </div>

          <div className="mem-card stack">
            <div className="spread"><div className="section-title">Tổng hợp theo {by === 'week' ? 'tuần' : 'tháng'}</div>
              <div className="seg" role="tablist" aria-label="Gom theo">
                <button role="tab" aria-selected={by === 'week'} className={by === 'week' ? 'on' : ''} onClick={() => setBy('week')}>Tuần</button>
                <button role="tab" aria-selected={by === 'month'} className={by === 'month' ? 'on' : ''} onClick={() => setBy('month')}>Tháng</button>
              </div></div>
            <div className="table-wrap"><table className="tbl">
              <thead><tr><th>Kỳ</th><th className="num">Đánh giá</th><th className="num">Sao TB</th><th className="num">Chưa tốt</th>{GROUPS.map((g) => <th key={g.key} className="num">{g.label}</th>)}</tr></thead>
              <tbody>{periods.map((p) => (
                <tr key={p.k}><td>{periodLabel(p.k, by)}</td><td className="num">{p.total}</td><td className="num">{p.avg.toFixed(1).replace('.', ',')}</td>
                  <td className="num">{p.bad.length ? <b style={{ color: 'var(--mem-danger)' }}>{p.bad.length}</b> : 0}</td>
                  {GROUPS.map((g) => { const n = p.bad.filter((r) => r.groups.includes(g.key)).length; return <td key={g.key} className="num">{n || '—'}</td> })}</tr>
              ))}</tbody>
            </table></div>
          </div>

          <div className="mem-card stack">
            <div className="spread"><div className="section-title">{filter ? `Đánh giá chưa tốt về ${gLabel(filter)} (${shown.length})` : `Tất cả đánh giá (${rows.length})`}</div>
              {filter && <button className="mem-btn mem-btn-sm" onClick={() => setFilter('')}>Bỏ lọc</button>}</div>
            <div className="table-wrap"><table className="tbl">
              <thead><tr><th>Ngày</th>{branches.length > 1 && <th>Cửa hàng</th>}{scope !== 'google' && <th>Kênh</th>}<th className="num">Sao</th><th>Khách viết</th><th>Nhóm, vấn đề</th><th>Nguyên nhân và xử lý</th><th /></tr></thead>
              <tbody>{shown.map((r) => (
                <tr key={r.id}>
                  <td>{vnDate(r.review_date)}</td>{branches.length > 1 && <td>{name.get(r.branch_id) ?? '—'}</td>}{scope !== 'google' && <td>{chLabel(r.channel)}</td>}
                  <td className="num">{isBad(r) ? <b style={{ color: 'var(--mem-danger)' }}>{r.stars}★</b> : `${r.stars}★`}</td>
                  <td style={{ whiteSpace: 'pre-wrap', maxWidth: 320 }}>{r.customer && <b>{r.customer}: </b>}{r.content || '—'}</td>
                  <td>{r.groups.map((g) => <span key={g} className={`mem-tag ${isBad(r) ? 'mem-tag-danger' : 'mem-tag-success'}`} style={{ marginRight: 4 }}>{gLabel(g)}</span>)}
                    {r.issues.length > 0 && <div className="mem-caption">{r.issues.join(', ')}</div>}</td>
                  <td style={{ whiteSpace: 'pre-wrap' }}>{r.action || '—'}</td>
                  <td><div className="row" style={{ flexWrap: 'nowrap' }}><PhotoLinks paths={r.photos} />
                    {canWrite && <><button className="mem-btn mem-btn-sm" onClick={() => setEditing(r)}>Sửa</button><button className="mem-btn mem-btn-sm" onClick={() => void remove(r)}>Xóa</button></>}</div></td>
                </tr>
              ))}</tbody>
            </table></div>
          </div>
        </>
      )}
      {editing && <ReviewForm scope={scope} initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={list.reload} />}
    </div>
  )
}

function ReviewForm({ scope, initial, onClose, onSaved }: { scope?: Scope; initial: CustomerReview | null; onClose: () => void; onSaved: () => void }) {
  const { branches: all, branchId } = useAuth()
  const branches = storesFor(all.filter(isStore), scope)
  const toast = useToast()
  const [branch, setBranch] = useState(initial?.branch_id || branches.find((b) => b.id === branchId)?.id || branches.find((b) => /cửu long/i.test(b.name))?.id || branches[0]?.id || '')
  const channels = channelsFor(branches.find((b) => b.id === branch)?.name, scope)
  const [date, setDate] = useState(initial?.review_date ?? today())
  const [channel, setChannel] = useState(initial?.channel ?? (channels.some((c) => c.key === 'gmap') ? 'gmap' : channels[0]?.key ?? ''))
  const [stars, setStars] = useState(initial?.stars ?? 0)
  const [customer, setCustomer] = useState(initial?.customer ?? '')
  const [content, setContent] = useState(initial?.content ?? '')
  const [groups, setGroups] = useState<string[]>(initial?.groups ?? [])
  const [issues, setIssues] = useState<string[]>(initial?.issues ?? [])
  const [action, setAction] = useState(initial?.action ?? '')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const bad = stars > 0 && stars <= 3

  const toggleGroup = (k: string) => {
    if (groups.includes(k)) { setGroups(groups.filter((g) => g !== k)); setIssues(issues.filter((i) => groupOf(i) !== k)) } else setGroups([...groups, k])
  }
  const toggleIssue = (i: string, g: string) => {
    if (issues.includes(i)) setIssues(issues.filter((x) => x !== i))
    else { setIssues([...issues, i]); if (!groups.includes(g)) setGroups([...groups, g]) }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!branch) return setErr('Hãy chọn cửa hàng.')
    if (!channels.some((c) => c.key === channel)) return setErr('Hãy chọn kênh.')
    if (!stars) return setErr('Hãy chọn số sao khách cho.')
    if (bad && !groups.length) return setErr('Đánh giá từ 3 sao trở xuống: chọn ít nhất một nhóm vấn đề.')
    if (bad && !action.trim()) return setErr('Đánh giá từ 3 sao trở xuống: ghi nguyên nhân và cách xử lý.')
    setBusy(true); setErr('')
    try {
      const photos = [...(initial?.photos ?? [])]
      for (const f of files) { const p = await uploadPhoto(branch, await compressImage(f)); if (p) photos.push(p) }
      await saveCustomerReview({ id: initial?.id, branch_id: branch, review_date: date, channel, stars, customer: customer.trim(), content: content.trim(), groups, issues, action: action.trim(), photos })
      toast('Đã lưu đánh giá'); onSaved(); onClose()
    } catch (e2) { setErr(errText(e2)) } finally { setBusy(false) }
  }

  return (
    <Modal title={initial ? 'Sửa đánh giá khách' : 'Ghi đánh giá khách'} onClose={onClose} wide>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <div className="form-grid">
          {branches.length > 1 && <div className="field"><label htmlFor="cr-br">Cửa hàng</label><select id="cr-br" className="input" value={branch} onChange={(e) => setBranch(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>}
          <div className="field"><label htmlFor="cr-date">Ngày khách đánh giá</label><input id="cr-date" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          {channels.length > 1 && <div className="field"><label htmlFor="cr-ch">Kênh</label><select id="cr-ch" className="input" value={channel} onChange={(e) => setChannel(e.target.value)}>{channels.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></div>}
          <div className="field"><label htmlFor="cr-cus">Tên khách (nếu có)</label><input id="cr-cus" className="input" value={customer} onChange={(e) => setCustomer(e.target.value)} /></div>
        </div>
        <div className="field"><label>Số sao</label>
          <div className="chip-row">{[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} className={`chip ${stars === n ? 'on' : ''}`} onClick={() => setStars(n)}>{n} ★</button>)}</div></div>
        <div className="field"><label htmlFor="cr-content">Khách viết gì</label><textarea id="cr-content" className="input" rows={3} placeholder="Chép nội dung đánh giá của khách" value={content} onChange={(e) => setContent(e.target.value)} /></div>
        <div className="field"><label>{bad ? 'Nhóm vấn đề (bắt buộc), bấm vấn đề cụ thể nếu có' : stars >= 4 ? 'Khách khen về (không bắt buộc)' : 'Nhóm vấn đề'}</label>
          <div className="stack" style={{ gap: 8 }}>{GROUPS.map((g) => (
            <div key={g.key} className="chip-row" style={{ alignItems: 'center' }}>
              <button type="button" className={`chip ${groups.includes(g.key) ? 'on' : ''}`} onClick={() => toggleGroup(g.key)} style={{ minWidth: 104 }}>{g.label}</button>
              {bad && g.issues.map((i) => <button type="button" key={i} className={`chip ${issues.includes(i) ? 'on' : ''}`} style={{ fontWeight: 500 }} onClick={() => toggleIssue(i, g.key)}>{i}</button>)}
            </div>
          ))}</div></div>
        <div className="field"><label htmlFor="cr-act">Nguyên nhân và cách xử lý{bad ? ' (bắt buộc)' : ''}</label><textarea id="cr-act" className="input" rows={2} value={action} onChange={(e) => setAction(e.target.value)} /></div>
        <PhotoPicker files={files} onChange={setFiles} label="Ảnh chụp đánh giá" />
        {err && <div className="alert bad" role="alert">{err}</div>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="mem-btn" onClick={onClose}>Hủy</button>
          <button className="mem-btn mem-btn-primary" disabled={busy}>{busy ? 'Đang lưu...' : 'Lưu'}</button>
        </div>
      </form>
    </Modal>
  )
}

