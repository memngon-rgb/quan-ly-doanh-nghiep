import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from './auth'
import { IconLogout } from './icons'
import { NewPasswordForm } from './Password'
import { isDemo } from './supabase'
import { Modal } from './ui'
import { fetchCompanyTheme, useTheme } from './theme'
import { resetDemo } from './demo'
import { ROLE_LABEL, type AppModule } from './types'
import { startMobileTables } from './mobileTables'

/** Thứ tự các nhóm trong thanh bên ('' = mục đứng riêng ở trên cùng). Nhóm lạ tự xếp ngay trước Quản trị. */
const GROUP_ORDER = ['', 'Tài chính', 'Chi phí & công nợ', 'Kho & hàng hoá', 'Phân tích', 'Báo cáo cửa hàng', 'Marketing', 'Nhân sự', 'Quản trị']
const NAV_OPEN_KEY = 'mem.nav.open'

export function Layout({ modules }: { modules: AppModule[] }) {
  const { access, can, signOut, branches } = useAuth()
  const theme = useTheme()
  const [more, setMore] = useState(false)
  const [changePw, setChangePw] = useState(false)
  // Thu ngân dùng PIN do Chủ cấp và đặt lại, nên chỉ Chủ tự đổi mật khẩu
  const ownPassword = !isDemo && access?.profile.role === 'owner'
  useEffect(() => startMobileTables(), [])
  const loc = useLocation()
  useEffect(() => { setMore(false) }, [loc.pathname])
  useEffect(() => { void fetchCompanyTheme().catch(() => undefined) }, [])
  // Gom các mục theo nhóm (mỗi mục tự khai báo nhóm), sắp nhóm theo thứ tự cố định bên dưới
  const items = modules.flatMap((m) => m.nav.filter((n) => can(n.perm)).map((n) => ({ ...n, group: n.group ?? m.title })))
  const rank = (g: string) => { const i = GROUP_ORDER.indexOf(g); return i >= 0 ? i : GROUP_ORDER.indexOf('Quản trị') - 0.5 }
  const groups = [...new Set(items.map((i) => i.group))].sort((a, b) => rank(a) - rank(b))
  // Máy tính: mỗi nhóm thu gọn, bấm tên nhóm mới xổ mục con; nhóm đang mở trang luôn xổ sẵn
  const activeGroup = items.find((n) => n.path === loc.pathname)?.group
  const [open, setOpen] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(NAV_OPEN_KEY) ?? '[]') as string[] } catch { return [] } })
  useEffect(() => { if (activeGroup && !open.includes(activeGroup)) setOpen((o) => [...o, activeGroup]) }, [activeGroup]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { localStorage.setItem(NAV_OPEN_KEY, JSON.stringify(open)) }, [open])
  const toggle = (g: string) => setOpen((o) => (o.includes(g) ? o.filter((x) => x !== g) : [...o, g]))

  return (
    <div className="mem-app">
      <nav className="mem-sidebar" aria-label="Điều hướng chính">
        <div className="brand">
          <div className="brand-logo" style={theme.logo ? { background: 'none' } : undefined}>
            {theme.logo
              ? <img src={theme.logo} alt="" style={{ width: 32, height: 32, objectFit: 'contain', borderRadius: 9 }} />
              : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round"><path d="M6 19v-7M12 19V6M18 19v-4" /></svg>}
          </div>
          <span>{theme.name}</span>
        </div>
        {groups.map((g) => (
          <div key={g || 'top'} style={{ display: 'contents' }}>
            {g && (
              <button type="button" className={`nav-group${open.includes(g) ? ' open' : ''}${g === activeGroup ? ' has-active' : ''}`} aria-expanded={open.includes(g)} onClick={() => toggle(g)}>
                <span>{g}</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
              </button>
            )}
            {items.filter((n) => n.group === g).map((n) => (
              <NavLink key={n.path} to={n.path} end className={({ isActive }) => `nav-item${isActive ? ' active' : ''}${items.indexOf(items.find((x) => x.path === n.path)!) >= 4 ? ' extra' : ''}${g && !open.includes(g) ? ' folded' : ''}`}>
                {n.icon}
                <span>{n.label}</span>
              </NavLink>
            ))}
          </div>
        ))}
        <button type="button" className="nav-item nav-more" aria-expanded={more} onClick={() => setMore(true)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          <span>Thêm</span>
        </button>
        <div className="side-foot">
          <div style={{ fontWeight: 800 }}>{access?.profile.full_name}</div>
          <div className="mem-caption">{access ? ROLE_LABEL[access.profile.role] : ''}</div>
          {ownPassword && <button className="link-btn" style={{ marginTop: 8 }} onClick={() => setChangePw(true)}>Đổi mật khẩu</button>}
          {!isDemo && (
            <button className="mem-btn mem-btn-sm" style={{ marginTop: 10 }} onClick={() => void signOut()}>
              <IconLogout /> Đăng xuất
            </button>
          )}
        </div>
      </nav>

      {more && (
        <div className="more-sheet-wrap" onClick={() => setMore(false)}>
          <div className="more-sheet" role="dialog" aria-label="Tất cả mục" onClick={(e) => e.stopPropagation()}>
            <div className="spread"><b>{theme.name}</b><button className="mem-btn mem-btn-sm" onClick={() => setMore(false)}>Đóng</button></div>
            {groups.map((g) => (
              <div key={g || 'top'}>
                {g && <div className="nav-group" style={{ display: 'block', padding: '12px 4px 4px' }}>{g}</div>}
                {items.filter((n) => n.group === g).map((n) => (
                  <NavLink key={n.path} to={n.path} end className={({ isActive }) => `sheet-item${isActive ? ' active' : ''}`}>{n.icon}<span>{n.label}</span></NavLink>
                ))}
              </div>
            ))}
            <div className="mem-caption" style={{ marginTop: 10 }}>{access?.profile.full_name} · {access ? ROLE_LABEL[access.profile.role] : ''}</div>
            {ownPassword && <button className="mem-btn" style={{ marginTop: 8, width: '100%', justifyContent: 'center' }} onClick={() => { setMore(false); setChangePw(true) }}>Đổi mật khẩu</button>}
            {!isDemo && <button className="mem-btn" style={{ marginTop: 8, width: '100%' }} onClick={() => void signOut()}><IconLogout /> Đăng xuất</button>}
          </div>
        </div>
      )}

      {changePw && (
        <Modal title="Đổi mật khẩu" onClose={() => setChangePw(false)}>
          <NewPasswordForm onDone={() => setChangePw(false)} onCancel={() => setChangePw(false)} />
        </Modal>
      )}

      <main className="mem-content">
        {isDemo && (
          <div className="banner">
            DỮ LIỆU MINH HỌA · Bản xem thử, chưa kết nối Supabase. Dữ liệu chỉ lưu trong trình duyệt này.{' '}
            <button className="mem-btn mem-btn-sm" onClick={() => { resetDemo(); location.reload() }}>Đặt lại dữ liệu mẫu</button>
          </div>
        )}
        {branches.length === 0 && can('admin.users') && (
          <div className="banner">Bước đầu tiên: bạn chưa có chi nhánh nào. <Link to="/admin/users">Bấm vào đây để thêm chi nhánh</Link> (ví dụ tên cửa hàng), sau đó mới nhập được thu chi.</div>
        )}
        <Outlet />
      </main>
    </div>
  )
}
