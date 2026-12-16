import { useMemo, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../core/auth'
import { BranchSelect } from '../../core/BranchSelect'
import { DateRangePicker, type Range } from '../../core/DateRange'
import StoreSummary from './StoreSummary'
import { addDays, money, num, today, vnDate } from '../../core/format'
import { Empty, ErrorBox, Loading, Modal, PageHead, errText, useAsync, useToast } from '../../core/ui'
import { listActuals, listPayments, listTx } from '../finance/api'
import { SRC_LABEL, expectedPos, type Src } from '../finance/reconLogic'
import { chLabel } from './AppReviews'
import { addIssue, listAppReviews, listOpenIssues, listShiftReports, resolveIssue, type StoreIssue } from './api'
import { isStore } from './PhotoBits'

const days = (from: string) => Math.max(0, Math.round((Date.parse(today()) - Date.parse(from)) / 86_400_000))

/** Tổng quan cửa hàng: báo cáo các mục theo khoảng ngày (thu ngân xem được), rồi việc đang mở (quản lý). */
export default function StoreOverview() {
  const { can } = useAuth()
  const [range, setRange] = useState<Range>({ from: today(), to: today() })
  return (
    <div className="stack">
      <PageHead title="Tổng quan cửa hàng" controls={<><DateRangePicker value={range} onChange={setRange} /><BranchSelect /></>} />
      <StoreSummary range={range} />
      {can('store.overview') && <OpenWork />}
    </div>
  )
}

/** Những việc đang mở cần theo dõi, giải trình (quyền store.overview). */
function OpenWork() {
  const { branches: all, branchId } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const name = useMemo(() => new Map(all.map((b) => [b.id, b.name])), [all])
  const from = addDays(today(), -60)
  const recent = addDays(today(), -14)

  const issues = useAsync(() => listOpenIssues(branchId), [branchId])
  const recon = useAsync(async () => {
    const [acts, pays, tx] = await Promise.all([listActuals(branchId, from, today()), listPayments(branchId, from, today()), listTx(branchId, from, today())])
    return acts.map((a) => {
      const pos = expectedPos(pays, tx, a.branch_id, a.source as Src, a.date_from, a.date_to)
      const diff = pos - a.amount
      return { a, diff, off: diff !== 0 }
    }).filter((r) => (r.off && r.a.explain_status === 'none') || (r.a.recovery > 0 && r.a.recovery_status === 'pending'))
      .sort((x, y) => (x.a.date_from < y.a.date_from ? 1 : -1))
  }, [branchId])
  // Ngày đã có doanh thu iPOS (trừ hôm nay) mà cửa hàng chưa khai doanh thu thực tế nguồn nào
  const gaps = useAsync(async () => {
    const [acts, pays] = await Promise.all([listActuals(branchId, recent, today()), listPayments(branchId, recent, today())])
    const byDay = new Map<string, { branch: string; date: string }>()
    for (const p of pays) if (p.amount > 0 && p.pay_date < today() && !acts.some((a) => a.branch_id === p.branch_id && a.date_from <= p.pay_date && a.date_to >= p.pay_date)) byDay.set(`${p.branch_id}|${p.pay_date}`, { branch: p.branch_id, date: p.pay_date })
    return [...byDay.values()].sort((x, y) => (x.date < y.date ? 1 : -1))
  }, [branchId])
  const shifts = useAsync(async () => (await listShiftReports(branchId, recent, today())).filter((r) => !r.reviewed_at), [branchId])
  const reviews = useAsync(async () => (await listAppReviews(branchId, recent, today())).filter((r) => r.bad_count > 0 || r.incident.trim()), [branchId])
  const [adding, setAdding] = useState(false)
  const [closing, setClosing] = useState<StoreIssue | null>(null)

  const total = (issues.data?.length ?? 0) + (recon.data?.length ?? 0) + (gaps.data?.length ?? 0) + (shifts.data?.length ?? 0) + (reviews.data?.length ?? 0)
  const loading = issues.loading || recon.loading || gaps.loading || shifts.loading || reviews.loading

  return (
    <div className="stack">
      <div className="section-title ss-head">Việc đang mở</div>
      {!loading && total === 0 && <div className="alert good"><div><span className="t">Không có việc nào đang mở.</span> Mọi thứ đã được xử lý.</div></div>}
      <div className="ov-2 ov-work">

      <div className="mem-card stack">
        <div className="spread">
          <div className="section-title">Vấn đề đang theo dõi {issues.data ? `(${issues.data.length})` : ''}</div>
          <button className="mem-btn mem-btn-primary" onClick={() => setAdding(true)}>Thêm vấn đề</button>
        </div>
        {issues.loading ? <Loading /> : issues.error ? <ErrorBox error={issues.error} retry={issues.reload} /> : !issues.data?.length ? (
          <Empty title="Chưa có vấn đề nào đang theo dõi" hint="Ví dụ: hàng hóa hư hỏng, thiết bị hỏng, khách phản ánh. Bấm “Thêm vấn đề” để ghi lại, đến khi xử lý xong thì bấm “Đã xử lý”." />
        ) : issues.data.map((i) => (
          <div key={i.id} className="list-item">
            <div>
              <b>{i.title}</b>
              <div className="mem-caption">{name.get(i.branch_id) ?? '—'} · từ {vnDate(i.issue_date)} · đã mở {days(i.issue_date)} ngày</div>
              {i.detail && <div style={{ whiteSpace: 'pre-wrap' }}>{i.detail}</div>}
            </div>
            <button className="mem-btn mem-btn-sm" onClick={() => setClosing(i)}>Đã xử lý</button>
          </div>
        ))}
      </div>

      <div className="mem-card stack">
        <div className="spread">
          <div className="section-title">Ngày chưa ghi sổ thu ngân {gaps.data ? `(${gaps.data.length})` : ''}</div>
          <button className="mem-btn mem-btn-primary" onClick={() => navigate('/store/sales', { state: { tab: 'close' } })}>Mở Sổ thu ngân</button>
        </div>
        <div className="mem-caption">14 ngày gần đây đã có doanh thu iPOS nhưng cửa hàng chưa ghi sổ thu ngân.</div>
        {gaps.loading ? <Loading /> : gaps.error ? <ErrorBox error={gaps.error} retry={gaps.reload} /> : !gaps.data?.length ? <Empty title="Đã khai đủ các ngày" /> : gaps.data.map((g) => (
          <div key={`${g.branch}|${g.date}`} className="list-item"><div><b>{name.get(g.branch) ?? '—'}</b> · {vnDate(g.date)}</div><span className="mem-tag mem-tag-warning">Chưa khai</span></div>
        ))}
      </div>

      <div className="mem-card stack">
        <div className="spread">
          <div className="section-title">Đối soát cần giải trình {recon.data ? `(${recon.data.length})` : ''}</div>
          <button className="mem-btn" onClick={() => navigate('/store/sales', { state: { tab: 'close' } })}>Mở Sổ thu ngân</button>
        </div>
        <div className="mem-caption">Trong 60 ngày gần đây: khoản khai lệch số POS mà chưa giải trình, và khoản truy thu chưa thu.</div>
        {recon.loading ? <Loading /> : recon.error ? <ErrorBox error={recon.error} retry={recon.reload} /> : !recon.data?.length ? <Empty title="Không có khoản nào cần giải trình" /> : recon.data.map(({ a, diff, off }) => (
          <div key={a.id} className="list-item">
            <div>
              <b>{name.get(a.branch_id) ?? '—'} · {SRC_LABEL[a.source as Src] ?? a.source}</b>
              <div className="mem-caption">{vnDate(a.date_from)}{a.date_to !== a.date_from ? ` đến ${vnDate(a.date_to)}` : ''}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              {off && a.explain_status === 'none' && <span className="mem-tag mem-tag-danger">{diff > 0 ? 'Thiếu' : 'Dư'} {num(Math.abs(diff))}đ · chưa giải trình</span>}{' '}
              {a.recovery > 0 && a.recovery_status === 'pending' && <span className="mem-tag mem-tag-warning">Truy thu {money(a.recovery)}</span>}
            </div>
          </div>
        ))}
      </div>

      <div className="mem-card stack">
        <div className="spread">
          <div className="section-title">Báo cáo ca chưa được xem {shifts.data ? `(${shifts.data.length})` : ''}</div>
          <button className="mem-btn" onClick={() => navigate('/store/reviews', { state: { tab: 'shift' } })}>Mở Báo cáo ca</button>
        </div>
        {shifts.loading ? <Loading /> : shifts.error ? <ErrorBox error={shifts.error} retry={shifts.reload} /> : !shifts.data?.length ? <Empty title="Đã xem hết báo cáo ca 14 ngày qua" /> : shifts.data.map((r) => (
          <div key={r.id} className="list-item">
            <div><b>{name.get(r.branch_id) ?? '—'}</b> · {vnDate(r.report_date)} · {r.shift === 'morning' ? 'Ca sáng' : 'Ca tối'}<div className="mem-caption">{r.kind === 'open' ? 'Tác phong đầu ca' : 'Báo cáo kết ca'}</div></div>
          </div>
        ))}
      </div>

      <div className="mem-card stack">
        <div className="spread">
          <div className="section-title">Đánh giá xấu, sự cố {reviews.data ? `(${reviews.data.length})` : ''}</div>
          <button className="mem-btn" onClick={() => navigate('/store/reviews', { state: { tab: reviews.data?.some((r) => r.channel !== 'gmap') ? 'food' : 'google' } })}>Mở Đánh giá</button>
        </div>
        {reviews.loading ? <Loading /> : reviews.error ? <ErrorBox error={reviews.error} retry={reviews.reload} /> : !reviews.data?.length ? <Empty title="Không có đánh giá xấu hay sự cố 14 ngày qua" /> : reviews.data.map((r) => (
          <div key={r.id} className="list-item">
            <div><b>{name.get(r.branch_id) ?? '—'}</b> · {vnDate(r.review_date)} · {chLabel(r.channel)}
              <div className="mem-caption">{r.bad_count > 0 ? `${r.bad_count} đánh giá từ 3 sao trở xuống` : ''}{r.incident ? ` · ${r.incident}` : ''}</div>
              {r.note && <div>{r.note}</div>}</div>
          </div>
        ))}
      </div>

      </div>
      {adding && <IssueForm onClose={() => setAdding(false)} onSaved={() => { toast('Đã thêm vấn đề'); issues.reload() }} />}
      {closing && <CloseForm issue={closing} onClose={() => setClosing(null)} onSaved={() => { toast('Đã đóng vấn đề'); issues.reload() }} />}
    </div>
  )
}

function IssueForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { branches: all, branchId } = useAuth()
  const branches = all.filter(isStore)
  const [branch, setBranch] = useState(branches.find((b) => b.id === branchId)?.id || branches[0]?.id || '')
  const [date, setDate] = useState(today())
  const [title, setTitle] = useState('')
  const [detail, setDetail] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!branch) return setErr('Hãy chọn cửa hàng.')
    if (!title.trim()) return setErr('Hãy gõ tiêu đề vấn đề.')
    setBusy(true); setErr('')
    try { await addIssue({ branch_id: branch, issue_date: date, title: title.trim(), detail: detail.trim() }); onSaved(); onClose() } catch (e2) { setErr(errText(e2)) } finally { setBusy(false) }
  }
  return (
    <Modal title="Thêm vấn đề cần theo dõi" onClose={onClose}>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        {branches.length > 1 && <div className="field"><label htmlFor="is-br">Cửa hàng</label><select id="is-br" className="input" value={branch} onChange={(e) => setBranch(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>}
        <div className="field"><label htmlFor="is-d">Ngày phát sinh</label><input id="is-d" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="field"><label htmlFor="is-t">Vấn đề</label><input id="is-t" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ví dụ: Hàng hóa hư hỏng cần theo dõi" /></div>
        <div className="field"><label htmlFor="is-x">Chi tiết</label><textarea id="is-x" className="input" value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="Mặt hàng, số lượng, nguyên nhân, đã xử lý gì..." /></div>
        {err && <div className="alert bad" role="alert">{err}</div>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="mem-btn" onClick={onClose}>Hủy</button>
          <button className="mem-btn mem-btn-primary" disabled={busy}>{busy ? 'Đang lưu...' : 'Thêm'}</button>
        </div>
      </form>
    </Modal>
  )
}

function CloseForm({ issue, onClose, onSaved }: { issue: StoreIssue; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [note, setNote] = useState('')
  async function go() { try { await resolveIssue(issue.id, note.trim()); onSaved(); onClose() } catch (e) { toast(errText(e), true) } }
  return (
    <Modal title="Đóng vấn đề" onClose={onClose}>
      <div className="stack">
        <b>{issue.title}</b>
        <div className="field"><label htmlFor="cl-n">Đã xử lý thế nào (không bắt buộc)</label><textarea id="cl-n" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <div className="row" style={{ justifyContent: 'flex-end' }}><button className="mem-btn" onClick={onClose}>Hủy</button><button className="mem-btn mem-btn-primary" onClick={() => void go()}>Đã xử lý</button></div>
      </div>
    </Modal>
  )
}
