import { useState, type FormEvent } from 'react'
import { PasswordInput } from './Password'
import { authLinkFailed, sb } from './supabase'
import { errText } from './ui'

export function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [forgot, setForgot] = useState(false)
  const [sent, setSent] = useState('')
  const [err, setErr] = useState(authLinkFailed ? 'Link trong email đã hết hạn hoặc đã dùng. Bấm "Quên mật khẩu" để gửi lại.' : '')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setErr('')
    if (forgot) {
      const { error } = await sb().auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + location.pathname })
      setBusy(false)
      if (error) setErr(/rate limit|security purposes/i.test(error.message) ? 'Vừa gửi thư rồi, hãy đợi một lúc rồi thử lại.' : errText(error))
      else setSent(email.trim())
      return
    }
    const { error } = await sb().auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (error) setErr(/invalid/i.test(error.message) ? 'Email hoặc mật khẩu chưa đúng.' : errText(error))
  }

  function switchMode(next: boolean) {
    setForgot(next)
    setSent('')
    setErr('')
  }

  return (
    <div className="login-wrap login-page">
      <form className="mem-card login-card stack" onSubmit={submit}>
        <div className="login-head">
          <img src={`${import.meta.env.BASE_URL}logo.png`} alt="Mềm" width={112} height={97} />
          <h1 className="page-title">{forgot ? 'Quên mật khẩu' : 'Mềm Workspace'}</h1>
          {forgot && <p className="mem-caption">Nhập email, hệ thống gửi link để đặt mật khẩu mới. Thu ngân quên PIN thì báo chủ doanh nghiệp đặt lại.</p>}
        </div>
        <div className="field">
          <label htmlFor="em">Email</label>
          <input id="em" className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        {!forgot && (
          <div className="field">
            <label htmlFor="pw">Mật khẩu</label>
            <PasswordInput id="pw" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
        )}
        {err && <div className="alert bad" role="alert">{err}</div>}
        {sent && <div className="alert good" role="status">Nếu {sent} có tài khoản, thư đặt lại mật khẩu đã được gửi. Kiểm tra cả mục Spam.</div>}
        <button className="mem-btn mem-btn-primary" style={{ justifyContent: 'center', minHeight: 44 }} disabled={busy}>
          {forgot ? (busy ? 'Đang gửi...' : 'Gửi link đặt lại') : busy ? 'Đang đăng nhập...' : 'Đăng nhập'}
        </button>
        <button type="button" className="link-btn" onClick={() => switchMode(!forgot)}>{forgot ? 'Quay lại đăng nhập' : 'Quên mật khẩu?'}</button>
      </form>
    </div>
  )
}
