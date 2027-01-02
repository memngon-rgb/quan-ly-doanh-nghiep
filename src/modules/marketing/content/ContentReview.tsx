import { useMemo, useState } from 'react'
import { useAuth } from '../../../core/auth'
import { today as getToday } from '../../../core/format'
import { ErrorBox, errText, Loading, Modal, useAsync, useToast } from '../../../core/ui'
import { decide, loadContent, moveDate, saveScript, setRule } from './api'
import { ContentCalendar } from './ContentCalendar'
import { BATCH, CHANNELS, dayLabel, fileCode, heldBack, openQuestions, overdue, REASONS, reviewQueue, type Content, type Rule, type Status } from './logic'
import '@fontsource-variable/montserrat'
import './content.css'

type Tab = 'duyet' | 'quay' | 'lich' | 'tieuchi'

function Lines({ text }: { text: string }) {
  return <>{text.split('\n').map((l, i) => {
    const cue = /^\s*\[.*\]\s*$/.test(l)
    return <p key={i} className={/\[(HỎI BẾP|CHUYỆN THẬT)/.test(l) ? 'ask' : cue ? 'cue' : undefined}>{l || '\u00a0'}</p>
  })}</>
}

function Meta({ c, today }: { c: Content; today: string }) {
  const ch = CHANNELS[c.channel]
  return (
    <div className="ct-meta">
      <span className="ct-dot" style={{ background: ch.color }} /><b>{ch.label}</b>
      <span>{dayLabel(c.publish_date, today)}</span>
    </div>
  )
}

function Script({ c }: { c: Content }) {
  return <div className="ct-script"><p className="cue">{[c.format, CHANNELS[c.channel].onCamera ? 'Lên hình' : 'Thu voice', c.problem].filter(Boolean).join(' · ')}</p><h4>Câu mở</h4><Lines text={c.hook} /><h4>Nội dung</h4><Lines text={c.body} /><h4>Kết</h4><Lines text={c.ending} /></div>
}

function ReasonSheet({ kind, onClose, onSend }: { kind: 'can_sua' | 'bo'; onClose: () => void; onSend: (reasons: string[], note: string) => void }) {
  const [picked, setPicked] = useState<string[]>([])
  const [note, setNote] = useState('')
  return (
    <Modal title={kind === 'bo' ? 'Vì sao bỏ bài này?' : 'Cần sửa chỗ nào?'} onClose={onClose}>
      <div className="ct">
        <div className="ct-chips">{REASONS[kind].map((r) => (
          <button key={r} type="button" aria-pressed={picked.includes(r)} onClick={() => setPicked((p) => (p.includes(r) ? p.filter((x) => x !== r) : [...p, r]))}>{r}</button>
        ))}</div>
        <textarea className="ct-input" rows={3} aria-label="Ghi thêm" placeholder="Ghi thêm, hoặc bấm micro trên bàn phím để nói" value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="ct-sheet-foot">
          <button type="button" className="ct-btn" onClick={onClose}>Đóng</button>
          <button type="button" className="ct-btn primary" disabled={!picked.length && !note.trim()} onClick={() => onSend(picked, note.trim())}>{kind === 'bo' ? 'Bỏ bài' : 'Gửi sửa'}</button>
        </div>
      </div>
    </Modal>
  )
}

function EditSheet({ c, onClose, onSave }: { c: Content; onClose: () => void; onSave: (p: Pick<Content, 'hook' | 'body' | 'ending'>) => void }) {
  const [v, setV] = useState({ hook: c.hook, body: c.body, ending: c.ending })
  const field = (k: keyof typeof v, label: string, rows: number) => (
    <label className="ct-field">{label}<textarea className="ct-input" rows={rows} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>
  )
  return (
    <Modal title={c.idea} onClose={onClose} wide>
      <div className="ct">
        {openQuestions(c).length > 0 && <p className="ct-hint">Thay phần [HỎI BẾP…] hoặc [CHUYỆN THẬT…] bằng câu trả lời là bài sẵn sàng quay.</p>}
        {field('hook', 'Câu mở', 3)}{field('body', 'Nội dung', 12)}{field('ending', 'Kết', 3)}
        <div className="ct-sheet-foot">
          <button type="button" className="ct-btn" onClick={onClose}>Đóng</button>
          <button type="button" className="ct-btn primary" onClick={() => onSave(v)}>Lưu</button>
        </div>
      </div>
    </Modal>
  )
}

export default function ContentReview() {
  const { can } = useAuth()
  const editable = can('mkt.edit')
  const toast = useToast()
  const today = getToday()
  const { data, error, reload } = useAsync(loadContent, [])
  const [tab, setTab] = useState<Tab>('duyet')
  const [done, setDone] = useState(0)
  const [full, setFull] = useState(false)
  const [sheet, setSheet] = useState<'can_sua' | 'bo' | null>(null)
  const [openId, setOpenId] = useState('')
  const [editing, setEditing] = useState<Content | null>(null)
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState<{ c: Content; to: Status } | null>(null)
  const [newRule, setNewRule] = useState('')
  const rows = data?.rows ?? []
  const queue = useMemo(() => reviewQueue(rows, today), [rows, today])
  const ready = useMemo(() => rows.filter((c) => c.status === 'da_duyet').sort((a, b) => a.publish_date.localeCompare(b.publish_date)), [rows])

  if (error) return <ErrorBox error={error} retry={reload} />
  if (!data) return <Loading />

  const run = async (fn: () => Promise<void>, after?: () => void) => {
    if (busy) return
    setBusy(true)
    try { await fn(); after?.() } catch (e) { toast(errText(e), true) } finally { setBusy(false); reload() }
  }
  const act = (c: Content, to: Status, reasons?: string[], note?: string) =>
    run(() => decide(c, to, reasons, note), () => { setSheet(null); setFull(false); setLast({ c, to }); if (tab === 'duyet') setDone((n) => n + 1) })
  const undo = () => {
    if (!last) return
    void run(() => decide({ ...last.c, status: last.to }, last.c.status), () => { setLast(null); if (tab === 'duyet') setDone((n) => Math.max(0, n - 1)) })
  }

  const current = done < BATCH ? queue[0] : undefined
  const total = Math.min(BATCH, done + queue.length)
  const held = heldBack(rows, today).length
  const late = overdue(rows, today).length
  const fixing = rows.filter((c) => c.status === 'can_sua').length
  const blocked = ready.filter((c) => openQuestions(c).length)
  const clear = ready.filter((c) => !openQuestions(c).length)
  const groups = [
    { title: 'Cần trả lời trước khi quay', list: blocked },
    { title: 'Thu voice', list: clear.filter((c) => !CHANNELS[c.channel].onCamera) },
    { title: 'Lên hình', list: clear.filter((c) => CHANNELS[c.channel].onCamera) },
  ].filter((g) => g.list.length)
  const opened = rows.find((c) => c.id === openId)
  const move = (c: Content, date: string) => run(() => moveDate(c.id, date), () => toast(`Đã dời sang ${dayLabel(date, today)}`))
  const rule = (r: Rule, status: Rule['status']) => run(() => setRule({ ...r, status }))

  return (
    <div className={`ct${tab === 'lich' ? ' wide' : ''}`}>
      <header className="ct-head">
        <h1>Content</h1>
        <div className="ct-seg" role="tablist">
          {([['duyet', 'Duyệt', queue.length], ['quay', 'Cần quay', 0], ['lich', 'Lịch', 0], ['tieuchi', 'Tiêu chí', 0]] as const).map(([k, label, n]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => { setTab(k); setLast(null) }}>{label}{n > 0 && <small>{n}</small>}</button>
          ))}
        </div>
      </header>

      {last && <div className="ct-undo" role="status"><span>{{ da_duyet: 'Đã duyệt', can_sua: 'Đã gửi sửa', bo: 'Đã bỏ', da_quay: 'Đã xong', cho_duyet: 'Đã đưa về chờ duyệt' }[last.to]}: {last.c.idea}</span><button type="button" onClick={undo} disabled={busy}>Hoàn tác</button></div>}

      {tab === 'duyet' && (current ? (
        <>
          <div className="ct-progress" aria-label={`Bài ${done + 1} trên ${total}`}>{Array.from({ length: total }, (_, i) => <i key={i} className={i < done ? 'on' : i === done ? 'now' : ''} />)}</div>
          <article className="ct-card" key={current.id}>
            <Meta c={current} today={today} />
            <h2>{current.idea}</h2>
            {full ? <Script c={current} /> : <div className="ct-hook"><Lines text={current.hook} /></div>}
            <button type="button" className="ct-link" aria-expanded={full} onClick={() => setFull(!full)}>{full ? 'Thu gọn' : 'Xem cả kịch bản'}</button>
            {current.ai_score != null && <p className="ct-ai">AI chấm {current.ai_score}/10. {current.ai_reason}</p>}
            {openQuestions(current).length > 0 && <p className="ct-hint">Còn {openQuestions(current).length} câu cần trả lời trước khi quay. Vẫn duyệt ý được.</p>}
          </article>
          {editable && <div className="ct-actions">
            <button type="button" className="ct-btn bad" disabled={busy} onClick={() => setSheet('bo')}>Bỏ</button>
            <button type="button" className="ct-btn" disabled={busy} onClick={() => setSheet('can_sua')}>Sửa</button>
            <button type="button" className="ct-btn primary" disabled={busy} onClick={() => void act(current, 'da_duyet')}>Duyệt</button>
          </div>}
          {sheet && <ReasonSheet key={sheet} kind={sheet} onClose={() => setSheet(null)} onSend={(r, n) => void act(current, sheet, r, n)} />}
        </>
      ) : (
        <div className="ct-card ct-done">
          <h2>{queue.length ? 'Xong lượt này' : 'Không còn bài chờ duyệt'}</h2>
          <p>{queue.length ? `Còn ${queue.length} bài, để mai cũng được.` : 'Các bài đã duyệt nằm ở mục Cần quay.'}</p>
          {queue.length > 0 && <button type="button" className="ct-btn primary" onClick={() => { setDone(0); setLast(null) }}>Duyệt thêm {Math.min(BATCH, queue.length)} bài</button>}
        </div>
      ))}
      {tab === 'duyet' && (held + late + fixing > 0) && <p className="ct-foot">{[held && `${held} bài điểm thấp được giữ lại`, late && `${late} bài đã quá ngày đăng`, fixing && `${fixing} bài đang chờ sửa`].filter(Boolean).join(' · ')}</p>}

      {tab === 'quay' && (groups.length ? groups.map((g) => (
        <section key={g.title} className="ct-group">
          <h3>{g.title}</h3>
          <div className="ct-list">{g.list.map((c) => (
            <details key={c.id}>
              <summary><div><Meta c={c} today={today} /><strong>{c.idea}</strong>{openQuestions(c).map((q, i) => <em key={i}>{q}</em>)}</div></summary>
              <Script c={c} />
              <div className="ct-row">
                <span className="ct-code">{fileCode(c)}</span>
                {editable && <><button type="button" className="ct-btn" onClick={() => setEditing(c)}>Sửa chữ</button>
                  {!openQuestions(c).length && <button type="button" className="ct-btn primary" disabled={busy} onClick={() => void act(c, 'da_quay')}>{CHANNELS[c.channel].onCamera ? 'Đã quay' : 'Đã thu voice'}</button>}</>}
              </div>
            </details>
          ))}</div>
        </section>
      )) : <div className="ct-card ct-done"><h2>Chưa có bài cần quay</h2><p>Duyệt vài bài trước, bài sẽ tự hiện ở đây.</p></div>)}

      {tab === 'lich' && <ContentCalendar rows={rows} today={today} editable={editable} onOpen={(c) => setOpenId(c.id)} onMove={(c, d) => void move(c, d)} />}
      {opened && !editing && <Modal title={opened.idea} onClose={() => setOpenId('')}>
        <div className="ct">
          <Meta c={opened} today={today} />
          {editable && <label className="ct-date">Ngày đăng<input type="date" value={opened.publish_date} disabled={busy} onChange={(e) => { if (e.target.value) void move(opened, e.target.value) }} /></label>}
          <Script c={opened} />
          <div className="ct-sheet-foot">
            <button type="button" className="ct-btn" onClick={() => setOpenId('')}>Đóng</button>
            {editable && <button type="button" className="ct-btn" onClick={() => setEditing(opened)}>Sửa chữ</button>}
            {editable && opened.status === 'cho_duyet' && <button type="button" className="ct-btn primary" disabled={busy} onClick={() => void act(opened, 'da_duyet')}>Duyệt</button>}
          </div>
        </div>
      </Modal>}

      {tab === 'tieuchi' && <>
        {([['de_xuat', 'AI đề xuất, chờ bạn xác nhận'], ['ap_dung', 'Đang áp dụng']] as const).map(([s, title]) => {
          const list = data.rules.filter((r) => r.status === s)
          return list.length > 0 && <section key={s} className="ct-group"><h3>{title}</h3><div className="ct-list">{list.map((r) => (
            <div key={r.id} className="ct-rule"><div><strong>{r.text}</strong>{r.evidence && <span>{r.evidence}</span>}</div>
              {editable && <div className="ct-row"><button type="button" className="ct-btn" disabled={busy} onClick={() => void rule(r, 'bo')}>{s === 'de_xuat' ? 'Không đúng' : 'Ngừng dùng'}</button>
                {s === 'de_xuat' && <button type="button" className="ct-btn primary" disabled={busy} onClick={() => void rule(r, 'ap_dung')}>Đúng</button>}</div>}
            </div>))}</div></section>
        })}
        {editable && <form className="ct-add" onSubmit={(e) => { e.preventDefault(); const text = newRule.trim(); if (text) void run(() => setRule({ text, status: 'ap_dung' }), () => setNewRule('')) }}>
          <input className="ct-input" aria-label="Tiêu chí mới" placeholder="Thêm tiêu chí của bạn" value={newRule} onChange={(e) => setNewRule(e.target.value)} />
          <button className="ct-btn primary" disabled={busy || !newRule.trim()}>Thêm</button>
        </form>}
      </>}
      {editing && <EditSheet c={editing} onClose={() => setEditing(null)} onSave={(p) => void run(() => saveScript(editing.id, p), () => setEditing(null))} />}
    </div>
  )
}
