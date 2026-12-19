import { useState, type FormEvent } from 'react'
import { useAuth } from '../../core/auth'
import { Empty, ErrorBox, Loading, Modal, PageHead, errText, useAsync, useToast } from '../../core/ui'
import { isDemo } from '../../core/supabase'
import { PIN_RE, createLoginUser, listUsers, randomPin, resetPin, saveBranch, updateUser, type UserRow } from '../../core/api'
import { ROLE_LABEL, type Role } from '../../core/types'

/** Vai trò không còn dùng (MOD cửa hàng, bỏ 19/12/2026): không cho chọn khi tạo hay đổi vai trò. */
const HIDDEN_ROLES: Role[] = ['store_mod']

const STORE_PERMS = [
  { code: 'store.shift', label: 'Báo cáo ca' },
  { code: 'store.close', label: 'Sổ thu ngân (chốt ca)' },
  { code: 'store.cash', label: 'Quỹ tiền mặt: xác nhận nộp tiền' },
  { code: 'store.review', label: 'Đánh giá food app' },
  { code: 'store.revenue', label: 'Đối soát cửa hàng' },
  { code: 'store.utility', label: 'Điện nước' },
  { code: 'store.utility_compare', label: 'So sánh điện nước giữa chi nhánh' },
  { code: 'store.overview', label: 'Tổng quan cửa hàng (vấn đề đang mở)' },
  { code: 'store.view', label: 'Chỉ xem mọi mục (không nhập, không sửa)' },
]
const FINANCE_PERMS = [
  { code: 'finance.edit', label: 'Sửa thu chi' },
  { code: 'finance.delete', label: 'Xóa thu chi, đối soát cửa hàng' },
]
const PAYABLE_PERMS = [
  { code: 'payable.view', label: 'Xem công nợ' },
  { code: 'payable.edit', label: 'Nhập lệnh, đặt tên, đối chiếu' },
]

const MARKETING_PERMS = [
  { code: 'mkt.view', label: 'Xem chỉ số social' },
  { code: 'mkt.edit', label: 'Nhập số liệu, quản lý kênh' },
]

const RECEIVABLE_PERMS = [
  { code: 'receivable.view', label: 'Xem phải thu khách' },
  { code: 'receivable.edit', label: 'Ghi nhận đơn nợ, khách trả tiền' },
]

export default function Users() {
  const { branches, reloadBranches } = useAuth()
  const toast = useToast()
  const users = useAsync(listUsers, [])
  const [edit, setEdit] = useState<UserRow | null>(null)
  const [adding, setAdding] = useState(false)
  const [bname, setBname] = useState('')
  const [bbusy, setBbusy] = useState(false)
  const [berr, setBerr] = useState('')

  async function addBranch(e: FormEvent) {
    e.preventDefault()
    if (!bname.trim()) return setBerr('Hãy gõ tên chi nhánh trước, ví dụ: Cửa hàng 1.')
    setBerr('')
    setBbusy(true)
    try {
      await saveBranch({ name: bname.trim() })
      setBname('')
      await reloadBranches()
      toast('Đã thêm chi nhánh')
    } catch (e2) {
      setBerr(errText(e2))
    } finally {
      setBbusy(false)
    }
  }
  async function renameBranch(id: string, current: string) {
    const n = prompt('Tên chi nhánh mới', current)
    if (!n || !n.trim() || n === current) return
    try { await saveBranch({ id, name: n.trim() }); await reloadBranches() } catch (e) { toast(errText(e), true) }
  }
  async function archiveBranch(id: string, name: string) {
    if (!confirm(`Ẩn chi nhánh “${name}”? Dữ liệu cũ vẫn được giữ nguyên.`)) return
    try { await saveBranch({ id, name, is_active: false }); await reloadBranches() } catch (e) { toast(errText(e), true) }
  }

  return (
    <div className="stack">
      <PageHead eyebrow="Quản trị" title="Người dùng và chi nhánh" sub="Chủ gán vai trò và chi nhánh cho từng người. Mỗi người chỉ thấy dữ liệu của chi nhánh được gán." />

      <div className="mem-card stack">
        <div className="section-title">Chi nhánh</div>
        {branches.length === 0 && <div className="alert warn"><div><span className="t">Chưa có chi nhánh nào.</span> Gõ tên cửa hàng vào ô bên dưới rồi bấm “Thêm chi nhánh”. Phải có ít nhất 1 chi nhánh thì mới nhập được thu chi.</div></div>}
        {branches.map((b) => (
          <div key={b.id} className="list-item">
            <b>{b.name}</b>
            <div className="row">
              <button className="mem-btn mem-btn-sm" onClick={() => void renameBranch(b.id, b.name)}>Đổi tên</button>
              <button className="mem-btn mem-btn-sm mem-btn-danger" onClick={() => void archiveBranch(b.id, b.name)}>Ẩn</button>
            </div>
          </div>
        ))}
        <form className="row" onSubmit={(e) => void addBranch(e)}>
          <input className="input" style={{ flex: 1, minWidth: 180 }} placeholder="Tên chi nhánh mới" value={bname} onChange={(e) => { setBname(e.target.value); setBerr('') }} aria-label="Tên chi nhánh mới" />
          <button className="mem-btn mem-btn-primary" disabled={bbusy}>{bbusy ? 'Đang thêm...' : 'Thêm chi nhánh'}</button>
        </form>
        {berr && <div className="alert bad" role="alert">{berr}</div>}
      </div>

      <div className="mem-card stack">
        <div className="spread">
          <div className="section-title">Người dùng</div>
          <button className="mem-btn mem-btn-primary" onClick={() => setAdding(true)}>Thêm người dùng</button>
        </div>
        {!isDemo && <div className="mem-caption">Thêm người dùng bằng email và PIN 6 số. Cần triển khai hàm admin-users trên Supabase một lần (xem hướng dẫn trong supabase/functions/admin-users).</div>}
        {users.loading ? <Loading /> : users.error ? <ErrorBox error={users.error} retry={users.reload} /> : !users.data?.length ? <Empty title="Chưa có người dùng" /> : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>Tên</th><th>Vai trò</th><th>Chi nhánh</th><th>Trạng thái</th><th /></tr></thead>
              <tbody>
                {users.data.map((u) => (
                  <tr key={u.id}>
                    <td><b>{u.full_name || '(chưa đặt tên)'}</b></td>
                    <td>{ROLE_LABEL[u.role]}</td>
                    <td>{u.role === 'owner' ? 'Tất cả' : u.branch_ids.map((id) => branches.find((b) => b.id === id)?.name).filter(Boolean).join(', ') || <span className="mem-caption">Chưa gán</span>}</td>
                    <td><span className={`mem-tag ${u.is_active ? 'mem-tag-success' : 'mem-tag-danger'}`}>{u.is_active ? 'Đang dùng' : 'Đã khóa'}</span></td>
                    <td className="num"><button className="mem-btn mem-btn-sm" onClick={() => setEdit(u)}>Sửa</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {adding && <AddUser onClose={() => setAdding(false)} onSaved={() => { setAdding(false); users.reload() }} />}
      {edit && <UserForm user={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); users.reload() }} />}
    </div>
  )
}

function UserForm({ user, onClose, onSaved }: { user: UserRow; onClose: () => void; onSaved: () => void }) {
  const { branches, access } = useAuth()
  const toast = useToast()
  const [name, setName] = useState(user.full_name)
  const [role, setRole] = useState<Role>(user.role)
  const [active, setActive] = useState(user.is_active)
  const [bids, setBids] = useState<string[]>(user.branch_ids)
  const [perms, setPerms] = useState<string[]>(user.extra_perms)
  const [busy, setBusy] = useState(false)
  const self = access?.profile.id === user.id

  async function save() {
    setBusy(true)
    try { await updateUser(user.id, { full_name: name.trim(), role, is_active: active }, bids, perms); toast('Đã lưu'); onSaved() } catch (e) { toast(errText(e), true) } finally { setBusy(false) }
  }

  return (
    <Modal title="Sửa người dùng" onClose={onClose}>
      <div className="stack">
        <div className="field"><label htmlFor="un">Tên hiển thị</label><input id="un" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field"><label htmlFor="ur">Vai trò</label>
          <select id="ur" className="input" value={role} disabled={self} onChange={(e) => setRole(e.target.value as Role)}>
            {(Object.keys(ROLE_LABEL) as Role[]).filter((r) => !HIDDEN_ROLES.includes(r) || r === user.role).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
          <span className="mem-caption">Chủ xem mọi thứ. Quản lý toàn quyền Tài chính. Kế toán nội bộ thấy hết, sửa được nhưng không xóa. MOD cửa hàng chỉ dùng Báo cáo cửa hàng và Tổng quan cửa hàng. Nhân viên chỉ nhập và chỉ xem khoản mình nhập.</span></div>
        <div className="field"><span className="lbl">Chi nhánh được xem</span>
          <div className="chip-row">
            {branches.map((b) => {
              const on = bids.includes(b.id)
              return <button key={b.id} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setBids(on ? bids.filter((x) => x !== b.id) : [...bids, b.id])}>{b.name}</button>
            })}
          </div>
          {role === 'owner' && <span className="mem-caption">Chủ luôn xem được tất cả chi nhánh.</span>}</div>
        {role !== 'owner' && (
          <div className="field"><span className="lbl">Quyền mục “Báo cáo cửa hàng”</span>
            <div className="chip-row">
              {STORE_PERMS.map((p) => {
                const on = perms.includes(p.code)
                return <button key={p.code} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setPerms(on ? perms.filter((x) => x !== p.code) : [...perms, p.code])}>{p.label}</button>
              })}
            </div>
            <span className="mem-caption">Chọn đúng những tab người này được dùng. Quản lý mặc định có đủ, bạn có thể bổ sung thêm cho Nhân viên (MOD). Chủ luôn có đủ.</span></div>

        )}
        {role !== 'owner' && (
          <div className="field"><span className="lbl">Quyền sửa, xóa mục “Tài chính”</span>
            <div className="chip-row">
              {FINANCE_PERMS.map((p) => {
                const on = perms.includes(p.code)
                return <button key={p.code} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setPerms(on ? perms.filter((x) => x !== p.code) : [...perms, p.code])}>{p.label}</button>
              })}
            </div>
            <span className="mem-caption">Kế toán nội bộ mặc định được sửa nhưng không được xóa. Quản lý có cả hai. Chủ luôn có đủ.</span></div>
        )}
        {role !== 'owner' && (
          <div className="field"><span className="lbl">Quyền mục “Công nợ NCC”</span>
            <div className="chip-row">
              {PAYABLE_PERMS.map((p) => {
                const on = perms.includes(p.code)
                return <button key={p.code} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setPerms(on ? perms.filter((x) => x !== p.code) : [...perms, p.code])}>{p.label}</button>
              })}
            </div>
            <span className="mem-caption">Kế toán mặc định có đủ, Quản lý mặc định chỉ xem. Chủ luôn có đủ.</span></div>
        )}
        {role !== 'owner' && (
          <div className="field"><span className="lbl">Quyền mục “Phải thu khách”</span>
            <div className="chip-row">
              {RECEIVABLE_PERMS.map((p) => {
                const on = perms.includes(p.code)
                return <button key={p.code} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setPerms(on ? perms.filter((x) => x !== p.code) : [...perms, p.code])}>{p.label}</button>
              })}
            </div>
            <span className="mem-caption">Kế toán mặc định có đủ, Quản lý mặc định chỉ xem. Chủ luôn có đủ.</span></div>
        )}
        {role !== 'owner' && (
          <div className="field"><span className="lbl">Quyền mục “Marketing”</span>
            <div className="chip-row">
              {MARKETING_PERMS.map((p) => {
                const on = perms.includes(p.code)
                return <button key={p.code} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setPerms(on ? perms.filter((x) => x !== p.code) : [...perms, p.code])}>{p.label}</button>
              })}
            </div>
            <span className="mem-caption">Quản lý mặc định chỉ xem. Nhân viên marketing: cấp cả hai. Chủ luôn có đủ.</span></div>
        )}
        {!self && <ResetPin userId={user.id} />}
        <label className="row" style={{ cursor: self ? 'not-allowed' : 'pointer' }}><input type="checkbox" checked={active} disabled={self} onChange={(e) => setActive(e.target.checked)} /> Cho phép đăng nhập</label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="mem-btn" onClick={onClose}>Hủy</button>
          <button className="mem-btn mem-btn-primary" disabled={busy} onClick={() => void save()}>{busy ? 'Đang lưu...' : 'Lưu'}</button>
        </div>
      </div>
    </Modal>
  )
}

const CASHIER_PERMS = ['store.close', 'store.review']

/** Hiện PIN vừa đặt đúng một lần để chị đưa cho thu ngân. */
function PinShow({ pin }: { pin: string }) {
  return <div className="alert ok"><div><span className="t">PIN: <b style={{ letterSpacing: 4, fontSize: 18 }}>{pin}</b></span> Chỉ hiện một lần, hãy ghi đưa cho người dùng rồi đóng cửa sổ này.</div></div>
}

function PinField({ pin, setPin }: { pin: string; setPin: (p: string) => void }) {
  return (
    <div className="field"><label htmlFor="pin6">PIN 6 số</label>
      <div className="row">
        <input id="pin6" className="input" inputMode="numeric" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6 chữ số" style={{ flex: 1 }} />
        <button type="button" className="mem-btn" onClick={() => setPin(randomPin())}>Tạo ngẫu nhiên</button>
      </div>
      <span className="mem-caption">Không dùng dãy dễ đoán như 123456 hay 111111.</span></div>
  )
}

function ResetPin({ userId }: { userId: string }) {
  const toast = useToast()
  const [pin, setPin] = useState('')
  const [shown, setShown] = useState('')
  const [busy, setBusy] = useState(false)
  async function go() {
    if (!PIN_RE.test(pin)) return toast('PIN phải đúng 6 chữ số.', true)
    if (!confirm('Đặt lại PIN? PIN cũ sẽ không dùng được nữa.')) return
    setBusy(true)
    try { await resetPin(userId, pin); setShown(pin); setPin(''); toast('Đã đặt lại PIN') } catch (e) { toast(errText(e), true) } finally { setBusy(false) }
  }
  return (
    <div className="field"><span className="lbl">Đặt lại PIN</span>
      <PinField pin={pin} setPin={setPin} />
      <div className="row"><button type="button" className="mem-btn" disabled={busy || !pin} onClick={() => void go()}>{busy ? 'Đang đặt...' : 'Đặt lại PIN'}</button></div>
      {shown && <PinShow pin={shown} />}
    </div>
  )
}

function AddUser({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { branches } = useAuth()
  const toast = useToast()
  const stores = branches.filter((b) => b.name.trim().toUpperCase() !== 'CÔNG TY')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [pin, setPin] = useState('')
  const [role, setRole] = useState<Role>('staff')
  const [bids, setBids] = useState<string[]>([])
  const [perms, setPerms] = useState<string[]>(CASHIER_PERMS)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')

  async function save() {
    if (!email.trim()) return toast('Gõ email đăng nhập.', true)
    if (!PIN_RE.test(pin)) return toast('PIN phải đúng 6 chữ số.', true)
    if (bids.length === 0) return toast('Chọn ít nhất một chi nhánh.', true)
    setBusy(true)
    try {
      const id = await createLoginUser(email.trim(), name.trim(), pin)
      await updateUser(id, { full_name: name.trim(), role, is_active: true }, bids, perms)
      setDone(pin); toast('Đã tạo tài khoản')
    } catch (e) { toast(errText(e), true) } finally { setBusy(false) }
  }

  return (
    <Modal title="Thêm người dùng" onClose={done ? onSaved : onClose}>
      <div className="stack">
        {done ? (
          <>
            <PinShow pin={done} />
            <div className="row" style={{ justifyContent: 'flex-end' }}><button className="mem-btn mem-btn-primary" onClick={onSaved}>Xong</button></div>
          </>
        ) : (
          <>
            <div className="field"><label htmlFor="ae">Email đăng nhập</label><input id="ae" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            <div className="field"><label htmlFor="an">Tên hiển thị</label><input id="an" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ví dụ: Thu ngân Cửu Long" /></div>
            <PinField pin={pin} setPin={setPin} />
            <div className="field"><span className="lbl">Mẫu nhanh</span>
              <div className="chip-row">
                <button type="button" className="chip" onClick={() => { setRole('staff'); setPerms(CASHIER_PERMS) }}>Thu ngân cửa hàng (Sổ thu ngân, Đánh giá food app)</button>
              </div>
            </div>
            <div className="field"><label htmlFor="ar">Vai trò</label>
              <select id="ar" className="input" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                {(Object.keys(ROLE_LABEL) as Role[]).filter((r) => r !== 'owner' && !HIDDEN_ROLES.includes(r)).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></div>
            <div className="field"><span className="lbl">Chi nhánh</span>
              <div className="chip-row">
                {stores.map((b) => {
                  const on = bids.includes(b.id)
                  return <button key={b.id} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setBids(on ? bids.filter((x) => x !== b.id) : [...bids, b.id])}>{b.name}</button>
                })}
              </div></div>
            <div className="field"><span className="lbl">Quyền mục Báo cáo cửa hàng</span>
              <div className="chip-row">
                {STORE_PERMS.map((p) => {
                  const on = perms.includes(p.code)
                  return <button key={p.code} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setPerms(on ? perms.filter((x) => x !== p.code) : [...perms, p.code])}>{p.label}</button>
                })}
              </div></div>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="mem-btn" onClick={onClose}>Hủy</button>
              <button className="mem-btn mem-btn-primary" disabled={busy} onClick={() => void save()}>{busy ? 'Đang tạo...' : 'Tạo tài khoản'}</button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
