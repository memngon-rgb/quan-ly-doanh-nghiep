import { useState, type FormEvent } from 'react'
import { Empty, Modal, errText, useToast } from '../../core/ui'
import { deleteAccount, saveAccount } from './api'
import { PLATFORMS, platformOf, type Platform, type SocialAccount } from './logic'
import type { SocialData } from './SocialHub'

export default function SocialAccounts({ data, reload, canEdit }: { data: SocialData; reload: () => void; canEdit: boolean }) {
  const toast = useToast()
  const [editing, setEditing] = useState<SocialAccount | 'new' | null>(null)
  const count = (id: string) => data.stats.filter((s) => s.account_id === id).length

  async function remove(a: SocialAccount) {
    const n = count(a.id)
    if (!window.confirm(n ? `Xóa kênh “${a.name}” sẽ xóa luôn ${n} kỳ số liệu đã nhập. Nếu chỉ ngừng theo dõi, hãy bấm Sửa và bỏ chọn “Đang theo dõi”. Vẫn xóa?` : `Xóa kênh “${a.name}”?`)) return
    try { await deleteAccount(a.id); toast('Đã xóa kênh'); reload() } catch (e) { toast(errText(e), true) }
  }

  return (
    <div className="stack">
      <div className="spread">
        <span className="mem-caption">Mỗi trang, tài khoản là một kênh. Kênh ngừng theo dõi vẫn giữ số liệu cũ nhưng không tính vào Tổng quan.</span>
        {canEdit && <button className="mem-btn mem-btn-primary" onClick={() => setEditing('new')}>Thêm kênh</button>}
      </div>
      {data.accounts.length === 0 ? <Empty title="Chưa có kênh nào" hint="Ví dụ: Fanpage thương hiệu, Instagram, TikTok, Zalo OA." /> : (
        <div className="mem-card"><div className="table-wrap"><table className="tbl">
          <thead><tr><th>Kênh</th><th>Nền tảng</th><th>Liên kết</th><th className="num">Số kỳ đã nhập</th><th>Trạng thái</th>{canEdit && <th />}</tr></thead>
          <tbody>{data.accounts.map((a) => (
            <tr key={a.id}>
              <td><b>{a.name}</b></td>
              <td><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: platformOf(a.platform).color, marginRight: 6 }} />{platformOf(a.platform).label}</td>
              <td>{a.url ? <a href={a.url} target="_blank" rel="noreferrer noopener">Mở trang</a> : '—'}</td>
              <td className="num">{count(a.id)}</td>
              <td>{a.is_active ? <span className="mem-tag mem-tag-success">Đang theo dõi</span> : <span className="mem-tag mem-tag-neutral">Ngừng</span>}</td>
              {canEdit && <td><div className="row" style={{ flexWrap: 'nowrap' }}>
                <button className="mem-btn mem-btn-sm" onClick={() => setEditing(a)}>Sửa</button>
                <button className="mem-btn mem-btn-sm" onClick={() => void remove(a)}>Xóa</button></div></td>}
            </tr>
          ))}</tbody>
        </table></div></div>
      )}
      {editing && <AccountForm initial={editing === 'new' ? null : editing} nextSort={data.accounts.length + 1} onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  )
}

function AccountForm({ initial, nextSort, onClose, onSaved }: { initial: SocialAccount | null; nextSort: number; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [platform, setPlatform] = useState<Platform>(initial?.platform ?? 'facebook')
  const [name, setName] = useState(initial?.name ?? '')
  const [url, setUrl] = useState(initial?.url ?? '')
  const [active, setActive] = useState(initial?.is_active ?? true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setErr('Hãy đặt tên kênh.')
    if (url.trim() && !/^https?:\/\//i.test(url.trim())) return setErr('Liên kết phải bắt đầu bằng http:// hoặc https://')
    setBusy(true); setErr('')
    try { await saveAccount({ id: initial?.id, platform, name: name.trim(), url: url.trim(), is_active: active, sort: initial?.sort ?? nextSort }); toast('Đã lưu kênh'); onSaved(); onClose() } catch (e2) { setErr(errText(e2)) } finally { setBusy(false) }
  }
  return (
    <Modal title={initial ? 'Sửa kênh' : 'Thêm kênh social'} onClose={onClose}>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <div className="field"><span className="lbl">Nền tảng</span>
          <div className="chip-row">{PLATFORMS.map((p) => <button type="button" key={p.key} className={`chip ${platform === p.key ? 'on' : ''}`} onClick={() => setPlatform(p.key)}>{p.label}</button>)}</div></div>
        <div className="field"><label htmlFor="sa-name">Tên kênh</label><input id="sa-name" className="input" placeholder="Ví dụ: Fanpage Mềm" value={name} onChange={(e) => setName(e.target.value)} />
          <span className="mem-caption">Tên này dùng để khớp cột “Kênh” khi nhập từ file Excel.</span></div>
        <div className="field"><label htmlFor="sa-url">Liên kết trang (không bắt buộc)</label><input id="sa-url" className="input" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} /></div>
        <label className="row" style={{ cursor: 'pointer' }}><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Đang theo dõi</label>
        {err && <div className="alert bad" role="alert">{err}</div>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="mem-btn" onClick={onClose}>Hủy</button>
          <button className="mem-btn mem-btn-primary" disabled={busy}>{busy ? 'Đang lưu...' : 'Lưu'}</button>
        </div>
      </form>
    </Modal>
  )
}
