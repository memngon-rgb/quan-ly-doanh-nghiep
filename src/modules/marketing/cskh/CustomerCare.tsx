import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../../core/auth'
import { addDays, today, vnDate } from '../../../core/format'
import { isDemo } from '../../../core/supabase'
import { Empty, ErrorBox, Loading, Modal, PageHead, errText, useAsync, useToast } from '../../../core/ui'
import {
  addTask, loadCs, loadMembers, loadMessages, requestWorker, sendToGroup, setStaff, setTaskDone, setTracked,
  type CsData, type CsTask, type DailySummary, type Issue, type ZaloGroup, type ZaloStatus,
} from './api'

const REFRESH_MS = 30_000
/** Khách nhắn mà chưa ai trả lời quá ngần này thì coi là "đang chờ" */
export const WAIT_MIN = 15
/** Worker báo "còn sống" mỗi phút; quá 3 phút không thấy = chương trình đang tắt */
const ALIVE_MS = 3 * 60_000

type Tab = 'today' | 'tasks' | 'groups' | 'staff'
const TABS: [Tab, string][] = [['today', 'Tổng hợp'], ['tasks', 'Việc'], ['groups', 'Nhóm'], ['staff', 'Nhân viên']]

const MOOD: Record<DailySummary['mood'], [string, string, number]> = {
  gap: ['Cần xử lý ngay', 'mem-tag-danger', 0],
  chua_on: ['Chưa ổn', 'mem-tag-warning', 1],
  binh_thuong: ['Bình thường', 'mem-tag-neutral', 2],
  tot: ['Tốt', 'mem-tag-success', 3],
}
const SEV: Record<string, string> = { cao: 'mem-tag-danger', vua: 'mem-tag-warning', thap: 'mem-tag-neutral' }

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`
export function minutesText(min: number): string {
  if (min < 60) return `${Math.round(min)} phút`
  const h = Math.floor(min / 60), m = Math.round(min % 60)
  return h >= 24 ? `${Math.floor(h / 24)} ngày` : m ? `${h} giờ ${m} phút` : `${h} giờ`
}
/** Phút khách đang chờ (tin khách mới hơn tin Mềm), null nếu không chờ */
export function waitingMin(g: Pick<ZaloGroup, 'last_customer_msg_at' | 'last_staff_msg_at'>, nowMs = Date.now()): number | null {
  if (!g.last_customer_msg_at) return null
  if (g.last_staff_msg_at && g.last_staff_msg_at >= g.last_customer_msg_at) return null
  return (nowMs - Date.parse(g.last_customer_msg_at)) / 60000
}

/** Marketing · Chăm sóc khách hàng: đọc nhóm Zalo đã chọn, AI tổng hợp mỗi ngày. */
export default function CustomerCare() {
  const { can, access } = useAuth()
  const canEdit = can('mkt.edit')
  const toast = useToast()
  const [tab, setTab] = useState<Tab>('today')
  const [day, setDay] = useState(today())
  const from = addDays(day, -13)
  const cs = useAsync(() => loadCs(from, day), [from, day])
  const reload = cs.reload
  useEffect(() => {
    const run = () => { if (!document.hidden) reload() }
    const t = window.setInterval(run, REFRESH_MS)
    document.addEventListener('visibilitychange', run)
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', run) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function ask(req: string, ok: string) {
    try { await requestWorker(req); toast(ok); window.setTimeout(reload, 5000) } catch (e) { toast(errText(e), true) }
  }

  const data = cs.data
  return (
    <div className="stack dense">
      <PageHead title="Chăm sóc khách hàng" sub="Đọc tin nhắn các nhóm Zalo bạn chọn. Thời gian trả lời cập nhật mỗi 15 phút. Sáng hôm sau AI tổng hợp ngày hôm trước: việc đã làm, việc chưa làm, khách nào chưa ổn." />
      {cs.error && !data ? <ErrorBox error={cs.error} retry={reload} /> : !data ? <Loading /> : !data.hasTable ? (
        <div className="alert">Chưa tạo bảng. Mở Supabase → SQL Editor, dán file <b>supabase/migrations/0055_cs_zalo.sql</b> rồi bấm Run. Sau đó làm theo hướng dẫn trong <b>zalo-worker/README.md</b> để kết nối Zalo.</div>
      ) : (
        <>
          <Connect status={data.status} canEdit={canEdit} onAsk={ask} />
          <div className="seg" role="tablist" aria-label="Mục">
            {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
          </div>
          {tab === 'today' && <Overview data={data} day={day} setDay={setDay} canEdit={canEdit} onAsk={ask} goGroups={() => setTab('groups')} />}
          {tab === 'tasks' && <Tasks data={data} canEdit={canEdit} by={access?.profile.full_name ?? 'web'} onChanged={reload} />}
          {tab === 'groups' && <Groups groups={data.groups} canEdit={canEdit} onChanged={reload} onSync={() => ask('sync', 'Đã nhờ đọc lại danh sách nhóm, chờ khoảng 1 phút')} />}
          {tab === 'staff' && <Staff canEdit={canEdit} />}
        </>
      )}
    </div>
  )
}

function Connect({ status, canEdit, onAsk }: { status: ZaloStatus | null; canEdit: boolean; onAsk: (r: string, ok: string) => void }) {
  const alive = !!status?.last_seen && Date.now() - Date.parse(status.last_seen) < ALIVE_MS
  const state = !status || (!alive && status.state !== 'need_qr') ? 'offline' : status.state
  const [label, cls] = state === 'online' ? ['Đang kết nối', 'mem-tag-success'] : state === 'need_qr' ? ['Cần quét QR', 'mem-tag-warning'] : state === 'error' ? ['Có lỗi', 'mem-tag-danger'] : ['Chương trình đang tắt', 'mem-tag-neutral']
  return (
    <div className="mem-card stack" style={{ gap: 8 }}>
      <div className="spread">
        <div>
          <div className="section-title">Zalo {status?.account_name ? `· ${status.account_name}` : ''} <span className={`mem-tag ${cls}`}>{label}</span></div>
          <div className="mem-caption">
            {status?.message ? status.message + ' · ' : ''}
            {status?.last_seen ? `Lần cuối thấy chương trình: ${hhmm(status.last_seen)} ${vnDate(status.last_seen.slice(0, 10))}` : 'Chưa từng kết nối'}
          </div>
        </div>
        {canEdit && !isDemo && (
          <div className="row" style={{ gap: 4 }}>
            <button className="mem-btn mem-btn-sm" disabled={!alive} onClick={() => onAsk('relogin', 'Đang tạo mã QR mới, chờ khoảng 1 phút')}>Đăng nhập lại</button>
          </div>
        )}
      </div>
      {state === 'need_qr' && status?.qr_image && (
        <div className="row" style={{ gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <img src={status.qr_image} alt="Mã QR đăng nhập Zalo" width={180} height={180} style={{ borderRadius: 8, border: '1px solid var(--line, #e5e5e5)' }} />
          <ol className="mem-caption" style={{ margin: 0, paddingLeft: 18 }}>
            <li>Mở Zalo trên điện thoại của bạn</li>
            <li>Bấm biểu tượng quét mã QR (góc trên)</li>
            <li>Quét mã này rồi bấm <b>Đăng nhập</b></li>
            <li>Mã đổi mới mỗi khoảng 1 phút, trang tự tải lại</li>
          </ol>
        </div>
      )}
      {state === 'offline' && <div className="mem-caption">Máy chạy chương trình <b>zalo-worker</b> đang tắt hoặc mất mạng. Mở lại theo hướng dẫn trong <b>zalo-worker/README.md</b>. Tin nhắn trong lúc tắt sẽ không được ghi (khi bật lại chỉ đọc bù được tin của nhóm vừa chọn).</div>}
    </div>
  )
}

function Overview({ data, day, setDay, canEdit, onAsk, goGroups }: { data: CsData; day: string; setDay: (d: string) => void; canEdit: boolean; onAsk: (r: string, ok: string) => void; goGroups: () => void }) {
  const [open, setOpen] = useState<ZaloGroup | null>(null)
  const tracked = data.groups.filter((g) => g.is_tracked)
  const byId = useMemo(() => new Map(data.groups.map((g) => [g.group_id, g])), [data.groups])
  const todays = data.daily.filter((d) => d.day === day && byId.get(d.group_id)?.is_tracked)
  const openTasks = data.tasks.filter((t) => t.status === 'pending' && byId.get(t.group_id)?.is_tracked)
  const isToday = day === today()
  const waiting = isToday ? tracked.map((g) => ({ g, w: waitingMin(g) })).filter((x) => x.w != null && x.w >= WAIT_MIN) : []
  const rows = useMemo(() => {
    const ws = new Map(waiting.map((x) => [x.g.group_id, x.w!]))
    const ids = new Set([...todays.map((d) => d.group_id), ...ws.keys()])
    return [...ids].map((id) => ({ g: byId.get(id)!, s: todays.find((d) => d.group_id === id) ?? null, wait: ws.get(id) ?? null, tasks: openTasks.filter((t) => t.group_id === id) }))
      .filter((r) => r.g)
      .sort((a, b) => (a.s ? MOOD[a.s.mood][2] : 1.5) - (b.s ? MOOD[b.s.mood][2] : 1.5) || (b.wait ?? 0) - (a.wait ?? 0) || b.tasks.length - a.tasks.length)
  }, [todays, waiting, openTasks, byId]) // eslint-disable-line react-hooks/exhaustive-deps
  const bad = todays.filter((d) => d.mood === 'gap' || d.mood === 'chua_on').length
  const replies = todays.filter((d) => d.reply_avg_min != null)
  const avgReply = replies.length ? replies.reduce((a, d) => a + d.reply_avg_min! * d.customer_msgs, 0) / Math.max(1, replies.reduce((a, d) => a + d.customer_msgs, 0)) : null

  if (!tracked.length) return <Empty title="Chưa chọn nhóm nào để theo dõi" hint="Vào mục Nhóm, tích những nhóm khách hàng cần chăm sóc. Chương trình chỉ đọc tin của nhóm được chọn." action={<button className="mem-btn mem-btn-sm mem-btn-primary" onClick={goGroups}>Chọn nhóm</button>} />
  return (
    <>
      <div className="spread">
        <div className="chip-row">
          {[[today(), 'Hôm nay'], [addDays(today(), -1), 'Hôm qua']].map(([d, l]) => <button key={d} className={`chip ${day === d ? 'on' : ''}`} aria-pressed={day === d} onClick={() => setDay(d)}>{l}</button>)}
          <input className="input" type="date" value={day} max={today()} onChange={(e) => e.target.value && setDay(e.target.value)} style={{ width: 150 }} aria-label="Chọn ngày" />
        </div>
        {canEdit && !isDemo && <button className="mem-btn mem-btn-sm" onClick={() => onAsk(`summary:${day}`, 'Đã nhờ cập nhật số đo, chờ khoảng 1 phút')}>Cập nhật số đo {ddmm(day)}</button>}
      </div>
      <div className="mem-grid-4">
        <Kpi label="Nhóm có tin" value={`${todays.length}/${tracked.length}`} sub="nhóm đang theo dõi" />
        <Kpi label="Đang chờ trả lời" value={isToday ? String(waiting.length) : '—'} sub={isToday ? `khách nhắn quá ${WAIT_MIN} phút chưa ai trả lời` : 'chỉ tính cho hôm nay'} tone={waiting.length ? 'bad' : undefined} />
        <Kpi label="Việc chưa làm" value={String(openTasks.length)} sub="tất cả các ngày" tone={openTasks.length ? 'warn' : undefined} />
        <Kpi label="Nhóm chưa ổn" value={String(bad)} sub={avgReply != null ? `trả lời TB ${minutesText(avgReply)}` : 'chưa có số trả lời'} tone={bad ? 'bad' : undefined} />
      </div>
      {!rows.length ? (
        <Empty title={`Chưa có tổng hợp ngày ${ddmm(day)}`} hint={isToday ? 'Các nhóm đang theo dõi chưa có tin nhắn hôm nay. Bản tổng hợp AI có vào sáng mai.' : 'Ngày này các nhóm đang theo dõi không có tin nhắn, hoặc chương trình đang tắt.'} />
      ) : rows.map(({ g, s, wait, tasks }) => (
        <div key={g.group_id} className="mem-card stack" style={{ gap: 6 }}>
          <div className="spread">
            <div className="section-title" style={{ margin: 0 }}>{g.name || 'Nhóm không tên'}</div>
            <div className="row" style={{ gap: 4 }}>
              {wait != null && <span className="mem-tag mem-tag-danger">Khách chờ {minutesText(wait)}</span>}
              {s?.summary && <span className={`mem-tag ${MOOD[s.mood][1]}`}>{MOOD[s.mood][0]}</span>}
              <button className="mem-btn mem-btn-sm" onClick={() => setOpen(g)}>Xem tin</button>
            </div>
          </div>
          {s ? (
            <>
              <div>{s.summary || <span className="mem-caption">AI chưa tổng hợp ngày này (tự chạy khoảng 5h45 sáng hôm sau). Dưới đây là số đo tự động.</span>}</div>
              {s.issues.length > 0 && <div className="stack" style={{ gap: 6 }}>{s.issues.map((i, k) => <IssueRow key={k} i={i} groupId={g.group_id} canEdit={canEdit} />)}</div>}
              {s.done.length > 0 && <div className="mem-caption">Đã làm: {s.done.join(' · ')}</div>}
              {tasks.length > 0 && <div className="mem-caption"><b>Chưa làm:</b> {tasks.map((t) => t.title + (t.owner ? ` (${t.owner})` : '')).join(' · ')}</div>}
              {s.advice && <div className="mem-caption">💡 {s.advice}</div>}
              <div className="mem-caption">{s.customer_msgs} tin khách · {s.staff_msgs} tin Mềm{s.reply_avg_min != null ? ` · trả lời TB ${minutesText(s.reply_avg_min)}, lâu nhất ${minutesText(s.reply_max_min ?? s.reply_avg_min)}` : ''}{s.unanswered ? ' · cuối ngày còn tin khách chưa trả lời' : ''}</div>
            </>
          ) : <div className="mem-caption">Chưa tổng hợp. Tin khách cuối lúc {g.last_customer_msg_at ? hhmm(g.last_customer_msg_at) : '—'}.</div>}
        </div>
      ))}
      {open && <GroupModal g={open} s={data.daily.filter((d) => d.group_id === open.group_id).sort((a, b) => b.day.localeCompare(a.day))[0] ?? null} tasks={data.tasks.filter((t) => t.group_id === open.group_id)} canEdit={canEdit} onClose={() => setOpen(null)} />}
    </>
  )
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: 'bad' | 'warn' }) {
  return <div className="mem-card"><div className="rp-lbl">{label}</div><div className="mem-kpi" style={{ color: tone === 'bad' ? '#dc2626' : tone === 'warn' ? '#b45309' : undefined }}>{value}</div><div className="mem-caption">{sub}</div></div>
}

/** Một vấn đề AI tìm ra + tin nhắn gợi ý để chủ gửi luôn vào nhóm. */
function IssueRow({ i, groupId, canEdit }: { i: Issue; groupId: string; canEdit: boolean }) {
  const toast = useToast()
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(i.reply ?? '')
  const [busy, setBusy] = useState(false)
  async function send() {
    if (!text.trim() || !window.confirm('Gửi tin này vào nhóm Zalo bằng tài khoản của bạn?')) return
    setBusy(true)
    try { await sendToGroup(groupId, text.trim()); toast(isDemo ? 'Bản xem thử: không gửi thật' : 'Đã nhờ gửi, khoảng 10 giây sau tin sẽ vào nhóm'); setEditing(false) } catch (e) { toast(errText(e), true) } finally { setBusy(false) }
  }
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div><span className={`mem-tag ${SEV[i.severity] ?? 'mem-tag-neutral'}`}>{i.unhappy ? 'Khách không vui' : 'Vấn đề'}</span> {i.title}{i.owner ? <span className="mem-caption"> · phụ trách: {i.owner}</span> : null}</div>
      {i.reply && (
        <div style={{ background: '#f4f8f5', borderRadius: 8, padding: '6px 10px' }}>
          <div className="mem-caption">AI gợi ý trả lời</div>
          {editing ? <textarea className="input" rows={3} value={text} onChange={(e) => setText(e.target.value)} style={{ width: '100%' }} aria-label="Sửa tin trả lời" />
            : <div style={{ whiteSpace: 'pre-wrap' }}>{text}</div>}
          <div className="row" style={{ gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
            <button className="mem-btn mem-btn-sm" onClick={() => { void navigator.clipboard?.writeText(text); toast('Đã sao chép') }}>Sao chép</button>
            {canEdit && <button className="mem-btn mem-btn-sm" onClick={() => setEditing(!editing)}>{editing ? 'Xong sửa' : 'Sửa'}</button>}
            {canEdit && <button className="mem-btn mem-btn-sm mem-btn-primary" disabled={busy} onClick={() => void send()}>Gửi vào nhóm</button>}
          </div>
        </div>
      )}
    </div>
  )
}

function GroupModal({ g, s, tasks, canEdit, onClose }: { g: ZaloGroup; s: DailySummary | null; tasks: CsTask[]; canEdit: boolean; onClose: () => void }) {
  const toast = useToast()
  const msgs = useAsync(() => loadMessages(g.group_id), [g.group_id])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  async function send() {
    if (!text.trim() || !window.confirm('Gửi tin này vào nhóm Zalo bằng tài khoản của bạn?')) return
    setBusy(true)
    try {
      await sendToGroup(g.group_id, text.trim())
      toast(isDemo ? 'Bản xem thử: không gửi thật' : 'Đã nhờ gửi, khoảng 10 giây sau tin sẽ vào nhóm')
      setText('')
      window.setTimeout(msgs.reload, 15_000)
    } catch (e) { toast(errText(e), true) } finally { setBusy(false) }
  }
  const pending = tasks.filter((t) => t.status === 'pending')
  return (
    <Modal title={g.name || 'Nhóm'} onClose={onClose} wide>
      <div className="stack" style={{ gap: 10 }}>
        {s?.summary ? (
          <div className="stack" style={{ gap: 6 }}>
            <div className="row" style={{ gap: 6 }}><b>AI tổng hợp {ddmm(s.day)}</b><span className={`mem-tag ${MOOD[s.mood][1]}`}>{MOOD[s.mood][0]}</span></div>
            <div>{s.summary}</div>
            {s.issues.map((i, k) => <IssueRow key={k} i={i} groupId={g.group_id} canEdit={canEdit} />)}
            {s.advice && <div className="mem-caption">💡 {s.advice}</div>}
          </div>
        ) : <div className="mem-caption">AI chưa tổng hợp nhóm này. Lịch tổng hợp chạy nhiều lần mỗi ngày.</div>}
        {pending.length > 0 && <div className="mem-caption"><b>Việc chưa làm:</b> {pending.map((t) => t.title + (t.owner ? ` (${t.owner})` : '')).join(' · ')}</div>}
        <div className="section-title" style={{ margin: 0 }}>Tin nhắn</div>
        {msgs.error ? <ErrorBox error={msgs.error} retry={msgs.reload} /> : !msgs.data ? <Loading /> : !msgs.data.length ? <div className="mem-caption">Chưa có tin nào được ghi.</div> : (
          <div className="stack" style={{ gap: 4, maxHeight: '45vh', overflowY: 'auto' }}>
            {msgs.data.map((m) => (
              <div key={m.msg_id} style={{ alignSelf: m.is_self ? 'flex-end' : 'flex-start', maxWidth: '85%', background: m.is_self ? '#e8f3ec' : '#f4f4f5', borderRadius: 10, padding: '6px 10px' }}>
                <div className="mem-caption">{m.is_self ? 'Bạn' : 'Thành viên'} · {hhmm(m.sent_at)} {ddmm(m.sent_at.slice(0, 10))}</div>
                <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.text}</div>
              </div>
            ))}
          </div>
        )}
        {canEdit && (
          <div className="row" style={{ gap: 6, alignItems: 'flex-end' }}>
            <textarea className="input" rows={2} placeholder="Nhập tin trả lời vào nhóm…" value={text} onChange={(e) => setText(e.target.value)} style={{ flex: 1 }} aria-label="Tin trả lời" />
            <button className="mem-btn mem-btn-sm mem-btn-primary" disabled={busy || !text.trim()} onClick={() => void send()}>Gửi</button>
          </div>
        )}
        <div className="mem-caption">Hiện 80 tin gần nhất. Số điện thoại đã được che. Tin gửi bằng tài khoản Zalo đang kết nối.</div>
      </div>
    </Modal>
  )
}

function Tasks({ data, canEdit, by, onChanged }: { data: CsData; canEdit: boolean; by: string; onChanged: () => void }) {
  const toast = useToast()
  const [show, setShow] = useState<'pending' | 'done'>('pending')
  const [adding, setAdding] = useState<{ group: string; title: string }>({ group: '', title: '' })
  const tracked = data.groups.filter((g) => g.is_tracked)
  const name = new Map(data.groups.map((g) => [g.group_id, g.name]))
  const list = data.tasks.filter((t) => t.status === show && tracked.some((g) => g.group_id === t.group_id))
  async function toggle(t: CsTask) {
    try { await setTaskDone(t.id, t.status === 'pending', by); onChanged() } catch (e) { toast(errText(e), true) }
  }
  async function add() {
    if (!adding.group || !adding.title.trim()) return
    try { await addTask(adding.group, adding.title.trim()); setAdding({ group: adding.group, title: '' }); onChanged() } catch (e) { toast(errText(e), true) }
  }
  return (
    <div className="mem-card stack" style={{ gap: 8 }}>
      <div className="spread">
        <div className="chip-row">
          <button className={`chip ${show === 'pending' ? 'on' : ''}`} onClick={() => setShow('pending')}>Chưa làm ({data.tasks.filter((t) => t.status === 'pending').length})</button>
          <button className={`chip ${show === 'done' ? 'on' : ''}`} onClick={() => setShow('done')}>Đã xong (14 ngày)</button>
        </div>
      </div>
      {!list.length ? <div className="mem-caption">{show === 'pending' ? 'Không còn việc nào chưa làm.' : 'Chưa có việc nào xong.'}</div> : (
        <div className="table-wrap"><table className="tbl">
          <thead><tr><th>Việc</th><th>Nhóm</th><th>Từ ngày</th>{canEdit && <th />}</tr></thead>
          <tbody>{list.map((t) => (
            <tr key={t.id}>
              <td>{t.title}{t.owner ? <span className="mem-caption"> · {t.owner}</span> : null}{t.source === 'manual' ? <span className="mem-caption"> · thêm tay</span> : null}</td>
              <td>{name.get(t.group_id) ?? '—'}</td>
              <td>{ddmm(t.day)}</td>
              {canEdit && <td><button className="mem-btn mem-btn-sm" onClick={() => void toggle(t)}>{t.status === 'pending' ? 'Xong' : 'Mở lại'}</button></td>}
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {canEdit && tracked.length > 0 && (
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <select className="input" value={adding.group} onChange={(e) => setAdding({ ...adding, group: e.target.value })} aria-label="Nhóm" style={{ maxWidth: 240 }}>
            <option value="">Chọn nhóm…</option>
            {tracked.map((g) => <option key={g.group_id} value={g.group_id}>{g.name}</option>)}
          </select>
          <input className="input" placeholder="Thêm việc cần làm" value={adding.title} onChange={(e) => setAdding({ ...adding, title: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && void add()} style={{ flex: 1, minWidth: 180 }} />
          <button className="mem-btn mem-btn-sm mem-btn-primary" onClick={() => void add()}>Thêm</button>
        </div>
      )}
    </div>
  )
}

function Groups({ groups, canEdit, onChanged, onSync }: { groups: ZaloGroup[]; canEdit: boolean; onChanged: () => void; onSync: () => void }) {
  const toast = useToast()
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState('')
  const list = groups.filter((g) => !q || g.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => Number(b.is_tracked) - Number(a.is_tracked) || a.name.localeCompare(b.name, 'vi'))
  async function toggle(g: ZaloGroup) {
    setBusy(g.group_id)
    try { await setTracked(g.group_id, !g.is_tracked); toast(g.is_tracked ? 'Đã bỏ theo dõi' : 'Đã chọn. Trong 1–2 phút sẽ đọc lại tin 7 ngày gần nhất của nhóm.'); onChanged() } catch (e) { toast(errText(e), true) } finally { setBusy('') }
  }
  return (
    <div className="mem-card stack" style={{ gap: 8 }}>
      <div className="spread">
        <input className="input" placeholder="Tìm nhóm" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 260 }} aria-label="Tìm nhóm" />
        {canEdit && !isDemo && <button className="mem-btn mem-btn-sm" onClick={onSync}>Đọc lại danh sách nhóm</button>}
      </div>
      <div className="mem-caption">Đã chọn {groups.filter((g) => g.is_tracked).length}/{groups.length} nhóm. Chỉ nhóm được chọn mới bị đọc tin và tổng hợp; nhóm khác chỉ lưu tên.</div>
      {!groups.length ? <div className="mem-caption">Chưa có danh sách nhóm. Danh sách hiện ra sau khi chương trình zalo-worker đăng nhập Zalo lần đầu.</div> : (
        <div className="table-wrap"><table className="tbl">
          <thead><tr><th>Theo dõi</th><th>Nhóm</th><th>Thành viên</th><th>Tin cuối</th></tr></thead>
          <tbody>{list.map((g) => (
            <tr key={g.group_id}>
              <td><input type="checkbox" checked={g.is_tracked} disabled={!canEdit || busy === g.group_id} onChange={() => void toggle(g)} aria-label={`Theo dõi ${g.name}`} /></td>
              <td>{g.name || '—'}</td>
              <td>{g.total_member ?? '—'}</td>
              <td>{g.last_msg_at ? `${hhmm(g.last_msg_at)} ${ddmm(g.last_msg_at.slice(0, 10))}` : '—'}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  )
}

function Staff({ canEdit }: { canEdit: boolean }) {
  const toast = useToast()
  const m = useAsync(loadMembers, [])
  const [q, setQ] = useState('')
  async function toggle(uidv: string, v: boolean) {
    try { await setStaff(uidv, v); m.reload() } catch (e) { toast(errText(e), true) }
  }
  if (m.error) return <ErrorBox error={m.error} retry={m.reload} />
  if (!m.data) return <Loading />
  const list = m.data.filter((x) => !q || x.display_name.toLowerCase().includes(q.toLowerCase()))
  return (
    <div className="mem-card stack" style={{ gap: 8 }}>
      <div className="mem-caption">Đánh dấu ai là <b>người của Mềm</b>. Tin của họ được tính là đã trả lời khách; tin của người khác tính là tin khách. Tài khoản Zalo đang đăng nhập tự là người của Mềm.</div>
      <input className="input" placeholder="Tìm tên" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 260 }} aria-label="Tìm tên" />
      {!list.length ? <div className="mem-caption">Chưa có ai. Danh sách hiện ra khi các nhóm được chọn có tin nhắn.</div> : (
        <div className="table-wrap"><table className="tbl">
          <thead><tr><th>Người của Mềm</th><th>Tên Zalo</th></tr></thead>
          <tbody>{list.slice(0, 300).map((x) => (
            <tr key={x.uid}>
              <td><input type="checkbox" checked={x.is_staff} disabled={!canEdit} onChange={() => void toggle(x.uid, !x.is_staff)} aria-label={`Người của Mềm: ${x.display_name}`} /></td>
              <td>{x.display_name || '—'}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  )
}
