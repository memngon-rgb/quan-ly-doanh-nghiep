import { useMemo, useRef, useState, type FormEvent } from 'react'
import { exportXlsx, readTable } from '../../core/excel'
import { addDays, monthRange, num, thisMonth, today, vnDate } from '../../core/format'
import { Empty, Modal, errText, useToast } from '../../core/ui'
import { deleteStat, upsertStats } from './api'
import { FLOW_METRICS, TEMPLATE_HEADERS, daysIn, overlaps, parseImport, platformOf, type ImportRow, type SocialStat } from './logic'
import type { SocialData } from './SocialHub'

const dash = (v: number | null) => (v == null ? '—' : num(v))
const kindOf = (s: { period_from: string; period_to: string }) => {
  const n = daysIn(s.period_from, s.period_to)
  return n === 1 ? 'Ngày' : n === 7 ? 'Tuần' : s.period_from.endsWith('-01') && monthRange(s.period_from.slice(0, 7)).to === s.period_to ? 'Tháng' : `${n} ngày`
}

export default function SocialEntries({ data, reload, canEdit, goAccounts }: { data: SocialData; reload: () => void; canEdit: boolean; goAccounts: () => void }) {
  const toast = useToast()
  const [acc, setAcc] = useState('')
  const [editing, setEditing] = useState<SocialStat | 'new' | null>(null)
  const [importing, setImporting] = useState<{ rows: ImportRow[]; errors: string[]; file: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const name = useMemo(() => new Map(data.accounts.map((a) => [a.id, a])), [data.accounts])
  const rows = useMemo(() => data.stats.filter((s) => !acc || s.account_id === acc).sort((a, b) => (a.period_to < b.period_to ? 1 : a.period_to > b.period_to ? -1 : 0)), [data.stats, acc])

  if (!data.accounts.length) {
    return <Empty title="Chưa có kênh nào" hint="Thêm kênh trước rồi mới nhập số liệu." action={canEdit ? <button className="mem-btn mem-btn-primary" onClick={goAccounts}>Thêm kênh</button> : undefined} />
  }

  async function template() {
    const active = data.accounts.filter((a) => a.is_active)
    const { from, to } = monthRange(thisMonth())
    await exportXlsx('mau-so-lieu-social.xlsx', TEMPLATE_HEADERS, active.map((a) => [a.name, vnDate(from), vnDate(to), '', ...FLOW_METRICS.map(() => ''), '']))
  }
  async function pick(f: File | undefined) {
    if (!f) return
    try { setImporting({ ...parseImport(await readTable(f), data.accounts), file: f.name }) } catch (e) { toast(errText(e), true) } finally { if (fileRef.current) fileRef.current.value = '' }
  }
  async function remove(s: SocialStat) {
    if (!window.confirm(`Xóa số liệu ${name.get(s.account_id)?.name ?? ''} kỳ ${vnDate(s.period_from)} – ${vnDate(s.period_to)}?`)) return
    try { await deleteStat(s.id); toast('Đã xóa'); reload() } catch (e) { toast(errText(e), true) }
  }

  return (
    <div className="stack">
      <div className="spread">
        <select className="input" style={{ width: 'auto' }} value={acc} onChange={(e) => setAcc(e.target.value)} aria-label="Lọc theo kênh">
          <option value="">Tất cả kênh</option>
          {data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        {canEdit && (
          <div className="row">
            <button className="mem-btn mem-btn-sm" onClick={() => void template()}>Tải file mẫu</button>
            <button className="mem-btn mem-btn-sm" onClick={() => fileRef.current?.click()}>Nhập từ Excel</button>
            <input ref={fileRef} type="file" accept=".xlsx,.csv" hidden onChange={(e) => void pick(e.target.files?.[0])} />
            <button className="mem-btn mem-btn-primary" onClick={() => setEditing('new')}>Nhập số liệu</button>
          </div>
        )}
      </div>

      {rows.length === 0 ? (
        <Empty title="Chưa có số liệu nào" hint="Mỗi tuần hoặc mỗi tháng, mở trang quản trị của từng kênh (Meta Business Suite, TikTok Studio...) và chép số vào đây. Có thể nhập cả loạt bằng file mẫu Excel." />
      ) : (
        <div className="mem-card stack">
          <div className="section-title">Các kỳ đã nhập ({rows.length})</div>
          <div className="table-wrap"><table className="tbl">
            <thead><tr><th>Kỳ</th><th>Kênh</th><th className="num">Người theo dõi</th>{FLOW_METRICS.map((m) => <th key={m.key} className="num">{m.label}</th>)}<th>Ghi chú</th>{canEdit && <th />}</tr></thead>
            <tbody>{rows.map((s) => {
              const a = name.get(s.account_id)
              return (
                <tr key={s.id}>
                  <td>{vnDate(s.period_from)} – {vnDate(s.period_to)}<div className="mem-caption">{kindOf(s)}{s.source !== 'manual' ? ` · ${s.source === 'import' ? 'từ file' : 'tự động'}` : ''}</div></td>
                  <td>{a?.name ?? '—'}<div className="mem-caption">{a ? platformOf(a.platform).label : ''}</div></td>
                  <td className="num">{dash(s.followers)}</td>
                  {FLOW_METRICS.map((m) => <td key={m.key} className="num">{dash(s[m.key])}</td>)}
                  <td style={{ maxWidth: 220, whiteSpace: 'pre-wrap' }}>{s.note || '—'}</td>
                  {canEdit && <td><div className="row" style={{ flexWrap: 'nowrap' }}>
                    <button className="mem-btn mem-btn-sm" onClick={() => setEditing(s)}>Sửa</button>
                    <button className="mem-btn mem-btn-sm" onClick={() => void remove(s)}>Xóa</button></div></td>}
                </tr>
              )
            })}</tbody>
          </table></div>
        </div>
      )}

      {editing && <StatForm data={data} initial={editing === 'new' ? null : editing} defaultAcc={acc} onClose={() => setEditing(null)} onSaved={reload} />}
      {importing && <ImportPreview data={data} {...importing} onClose={() => setImporting(null)} onSaved={reload} />}
    </div>
  )
}

/** Kỳ nhanh: hôm qua, tuần trước (T2–CN), tháng trước, tháng này đến hôm qua. */
function quickPeriods() {
  const t = today(); const y = addDays(t, -1)
  const lastSun = addDays(t, -(((new Date().getDay() + 6) % 7) + 1))
  const prevMonth = monthRange(addDays(`${t.slice(0, 7)}-01`, -1).slice(0, 7))
  return [
    { label: 'Hôm qua', from: y, to: y },
    { label: 'Tuần trước', from: addDays(lastSun, -6), to: lastSun },
    { label: 'Tháng trước', from: prevMonth.from, to: prevMonth.to },
  ]
}

function StatForm({ data, initial, defaultAcc, onClose, onSaved }: { data: SocialData; initial: SocialStat | null; defaultAcc: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const active = data.accounts.filter((a) => a.is_active || a.id === initial?.account_id)
  const q = quickPeriods()
  const [account, setAccount] = useState(initial?.account_id ?? (defaultAcc || active[0]?.id || ''))
  const [from, setFrom] = useState(initial?.period_from ?? q[1].from)
  const [to, setTo] = useState(initial?.period_to ?? q[1].to)
  const [vals, setVals] = useState<Record<string, string>>(() => {
    const o: Record<string, string> = { followers: initial?.followers?.toString() ?? '' }
    for (const m of FLOW_METRICS) o[m.key] = initial?.[m.key]?.toString() ?? ''
    return o
  })
  const [note, setNote] = useState(initial?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const toNum = (s: string) => (s.trim() === '' ? null : Number(s.replace(/\D/g, '')))
  const fmt = (s: string) => (s === '' ? '' : new Intl.NumberFormat('vi-VN').format(Number(s)))
  const last = useMemo(() => data.stats.filter((s) => s.account_id === account && s.id !== initial?.id && s.followers != null).sort((a, b) => (a.period_to < b.period_to ? 1 : -1))[0], [data.stats, account, initial])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!account) return setErr('Hãy chọn kênh.')
    if (!from || !to || from > to) return setErr('Kỳ không hợp lệ: Từ ngày phải trước hoặc bằng Đến ngày.')
    if (to > today()) return setErr('Không nhập số liệu cho ngày chưa tới.')
    const row: ImportRow & { id?: string } = { id: initial?.id, account_id: account, period_from: from, period_to: to, followers: toNum(vals.followers), posts: null, reach: null, views: null, engagements: null, clicks: null, messages: null, note: note.trim() }
    for (const m of FLOW_METRICS) row[m.key] = toNum(vals[m.key])
    if (row.followers == null && FLOW_METRICS.every((m) => row[m.key] == null)) return setErr('Nhập ít nhất một chỉ số.')
    const clash = data.stats.find((s) => s.account_id === account && s.id !== initial?.id && overlaps(s, row) && !(s.period_from === from && s.period_to === to))
    if (clash) return setErr(`Kỳ này chồng ngày với kỳ đã nhập ${vnDate(clash.period_from)} – ${vnDate(clash.period_to)}. Số sẽ bị cộng hai lần: sửa kỳ đó hoặc chọn kỳ khác.`)
    const same = !initial && data.stats.find((s) => s.account_id === account && s.period_from === from && s.period_to === to)
    if (same && !window.confirm('Kỳ này đã có số liệu. Ghi đè bằng số mới?')) return
    setBusy(true); setErr('')
    try { await upsertStats([row], 'manual'); toast('Đã lưu số liệu'); onSaved(); onClose() } catch (e2) { setErr(errText(e2)) } finally { setBusy(false) }
  }

  return (
    <Modal title={initial ? 'Sửa số liệu' : 'Nhập số liệu social'} onClose={onClose} wide>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <div className="form-grid">
          <div className="field"><label htmlFor="ss-acc">Kênh</label>
            <select id="ss-acc" className="input" value={account} onChange={(e) => setAccount(e.target.value)}>{active.map((a) => <option key={a.id} value={a.id}>{a.name} · {platformOf(a.platform).label}</option>)}</select></div>
          <div className="field"><label htmlFor="ss-from">Từ ngày</label><input id="ss-from" className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="field"><label htmlFor="ss-to">Đến ngày</label><input id="ss-to" className="input" type="date" value={to} max={today()} onChange={(e) => setTo(e.target.value)} /></div>
        </div>
        <div className="chip-row">{q.map((p) => <button type="button" key={p.label} className={`chip ${from === p.from && to === p.to ? 'on' : ''}`} onClick={() => { setFrom(p.from); setTo(p.to) }}>{p.label}</button>)}</div>
        <div className="form-grid">
          <div className="field"><label htmlFor="ss-followers">Người theo dõi (cuối kỳ)</label>
            <input id="ss-followers" className="input" inputMode="numeric" value={fmt(vals.followers)} onChange={(e) => setVals({ ...vals, followers: e.target.value.replace(/\D/g, '') })} />
            {last && <span className="mem-caption">Lần trước: {num(last.followers!)} ({vnDate(last.period_to)})</span>}</div>
          {FLOW_METRICS.map((m) => (
            <div key={m.key} className="field"><label htmlFor={`ss-${m.key}`}>{m.label}</label>
              <input id={`ss-${m.key}`} className="input" inputMode="numeric" value={fmt(vals[m.key])} onChange={(e) => setVals({ ...vals, [m.key]: e.target.value.replace(/\D/g, '') })} />
              <span className="mem-caption">{m.hint}</span></div>
          ))}
        </div>
        <div className="field"><label htmlFor="ss-note">Ghi chú (chiến dịch, bài nổi bật...)</label><textarea id="ss-note" className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <span className="mem-caption">Ô để trống là chưa có số (khác với 0). Chỉ số trong kỳ là tổng của cả kỳ đã chọn.</span>
        {err && <div className="alert bad" role="alert">{err}</div>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="mem-btn" onClick={onClose}>Hủy</button>
          <button className="mem-btn mem-btn-primary" disabled={busy}>{busy ? 'Đang lưu...' : 'Lưu'}</button>
        </div>
      </form>
    </Modal>
  )
}

function ImportPreview({ data, rows, errors, file, onClose, onSaved }: { data: SocialData; rows: ImportRow[]; errors: string[]; file: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const name = new Map(data.accounts.map((a) => [a.id, a.name]))
  // Chồng ngày với kỳ đã lưu (khác kỳ) thì chặn; trùng đúng kỳ thì ghi đè
  const clashes = rows.flatMap((r) => data.stats.filter((s) => s.account_id === r.account_id && overlaps(s, r) && !(s.period_from === r.period_from && s.period_to === r.period_to))
    .map((s) => `${name.get(r.account_id)}: kỳ ${vnDate(r.period_from)} – ${vnDate(r.period_to)} chồng với kỳ đã có ${vnDate(s.period_from)} – ${vnDate(s.period_to)}.`))
  const overwrite = rows.filter((r) => data.stats.some((s) => s.account_id === r.account_id && s.period_from === r.period_from && s.period_to === r.period_to)).length
  const allErr = [...errors, ...clashes]
  async function save() {
    setBusy(true)
    try { await upsertStats(rows, 'import'); toast(`Đã nhập ${rows.length} kỳ`); onSaved(); onClose() } catch (e) { toast(errText(e), true) } finally { setBusy(false) }
  }
  return (
    <Modal title={`Nhập từ file ${file}`} onClose={onClose} wide>
      <div className="stack">
        <div>Đọc được <b>{rows.length}</b> kỳ hợp lệ{overwrite ? `, trong đó ${overwrite} kỳ đã có sẽ được ghi đè` : ''}.</div>
        {allErr.length > 0 && <div className="alert bad" role="alert"><div><div className="t">Cần sửa trong file ({allErr.length})</div>{allErr.slice(0, 12).map((e) => <div key={e}>{e}</div>)}{allErr.length > 12 && <div>… và {allErr.length - 12} lỗi khác</div>}</div></div>}
        {rows.length > 0 && (
          <div className="table-wrap" style={{ maxHeight: 280, overflow: 'auto' }}><table className="tbl">
            <thead><tr><th>Kênh</th><th>Kỳ</th><th className="num">Người theo dõi</th>{FLOW_METRICS.map((m) => <th key={m.key} className="num">{m.label}</th>)}</tr></thead>
            <tbody>{rows.slice(0, 50).map((r, i) => <tr key={i}><td>{name.get(r.account_id)}</td><td>{vnDate(r.period_from)} – {vnDate(r.period_to)}</td><td className="num">{dash(r.followers)}</td>{FLOW_METRICS.map((m) => <td key={m.key} className="num">{dash(r[m.key])}</td>)}</tr>)}</tbody>
          </table></div>
        )}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="mem-btn" onClick={onClose}>Hủy</button>
          <button className="mem-btn mem-btn-primary" disabled={busy || !rows.length || allErr.length > 0} onClick={() => void save()}>{busy ? 'Đang lưu...' : `Lưu ${rows.length} kỳ`}</button>
        </div>
        {allErr.length > 0 && <span className="mem-caption">Sửa hết lỗi trong file rồi chọn lại file để tránh nhập thiếu hoặc cộng trùng.</span>}
      </div>
    </Modal>
  )
}
