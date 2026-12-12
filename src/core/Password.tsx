import { useState, type FormEvent, type InputHTMLAttributes } from 'react'
import { IconEye, IconEyeOff } from './icons'
import { sb } from './supabase'
import { errText } from './ui'

/** Ô mật khẩu có nút mắt để xem lại chữ đang gõ */
export function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'>) {
  const [show, setShow] = useState(false)
  return (
    <div className="pw-wrap">
      <input {...props} className="input" type={show ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      <button type="button" className="pw-eye" onClick={() => setShow(!show)} aria-pressed={show} aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} title={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}>
        {show ? <IconEyeOff /> : <IconEye />}
      </button>
    </div>
  )
}

/** Đặt mật khẩu mới cho tài khoản đang đăng nhập (sau khi bấm link trong email, hoặc tự đổi) */
export function NewPasswordForm({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const [pw, setPw] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [ok, setOk] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setErr('')
    if (pw.length < 8) return setErr('Mật khẩu cần ít nhất 8 ký tự.')
    if (pw !== again) return setErr('Hai lần nhập chưa giống nhau.')
    setBusy(true)
    const { error } = await sb().auth.updateUser({ password: pw })
    setBusy(false)
    if (error) return setErr(/different from the old/i.test(error.message) ? 'Mật khẩu mới phải khác mật khẩu cũ.' : errText(error))
    setOk(true)
  }

  if (ok) {
    return (
      <div className="stack">
        <div className="alert good" role="status">Đã đổi mật khẩu. Lần sau đăng nhập bằng mật khẩu mới.</div>
        <button type="button" className="mem-btn mem-btn-primary" style={{ justifyContent: 'center' }} onClick={onDone}>Xong</button>
      </div>
    )
  }
  return (
    <form className="stack" onSubmit={submit}>
      <div className="field">
        <label htmlFor="np">Mật khẩu mới (ít nhất 8 ký tự)</label>
        <PasswordInput id="np" autoComplete="new-password" required value={pw} onChange={(e) => setPw(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="np2">Nhập lại mật khẩu mới</label>
        <PasswordInput id="np2" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} />
      </div>
      {err && <div className="alert bad" role="alert">{err}</div>}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        {onCancel && <button type="button" className="mem-btn" onClick={onCancel}>Hủy</button>}
        <button className="mem-btn mem-btn-primary" disabled={busy}>{busy ? 'Đang lưu...' : 'Lưu mật khẩu'}</button>
      </div>
    </form>
  )
}
