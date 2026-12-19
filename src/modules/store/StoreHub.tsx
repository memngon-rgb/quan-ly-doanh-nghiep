import { useState, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../../core/auth'
import { DateRangePicker, useDateRange, type Range } from '../../core/DateRange'
import { BranchSelect } from '../../core/BranchSelect'
import { isStore } from './PhotoBits'
import { Empty, PageHead } from '../../core/ui'
import AppReviews, { type Scope } from './AppReviews'
import CustomerReviews from './CustomerReviews'
import ShiftReports from './ShiftReports'
import { ActualsPanel } from '../finance/Actuals'
import ShiftCloseForm from './ShiftClose'
import Utilities from './Utilities'
import CashFund from './CashFund'
import UtilityCompare from './UtilityCompare'

function Revenue({ range, setRange }: { range: Range; setRange: (r: Range) => void }) {
  const { branchId } = useAuth()
  return <ActualsPanel range={range} branchId={branchId} onRange={setRange} />
}

/** Một phần của trang Đánh giá: Google (điểm, tổng số, từng đánh giá) hoặc food app (đang chờ cải tạo). */
function ReviewPart({ range, scope }: { range: Range; scope: Scope }) {
  return (
    <div className="stack">
      {scope === 'food' && <div className="alert warn">Phần đánh giá food app đang chờ cải tạo hệ thống. Trong lúc chờ, các bạn vẫn ghi như cũ ở đây.</div>}
      <div className="section-title">{scope === 'google' ? 'Điểm và số đánh giá mỗi ngày' : 'Số đánh giá mỗi ngày'}</div>
      <AppReviews range={range} scope={scope} />
      <div className="section-title">Từng đánh giá của khách</div>
      <CustomerReviews range={range} scope={scope} />
    </div>
  )
}

/** strict: chỉ người có đúng quyền này (Chủ luôn có); quyền "chỉ xem mọi mục" store.view không mở được. */
type Tab = { key: string; label: string; perm: string; strict?: boolean; el: (range: Range, setRange: (r: Range) => void) => ReactNode }

/** Các mục của nhóm "Báo cáo cửa hàng" trên menu; mỗi mục có một hay vài tab, tab nào chỉ hiện khi có quyền. */
export const SECTIONS: { key: string; title: string; tabs: Tab[] }[] = [
  {
    key: 'sales', title: 'Báo cáo doanh thu',
    tabs: [
      { key: 'close', label: 'Sổ thu ngân', perm: 'store.close', el: () => <ShiftCloseForm /> },
    ],
  },
  {
    key: 'recon', title: 'Đối soát cửa hàng',
    tabs: [{ key: 'revenue', label: 'Đối soát cửa hàng', perm: 'store.revenue', el: (r, set) => <Revenue range={r} setRange={set} /> }],
  },
  {
    key: 'cash', title: 'Quỹ tiền mặt',
    tabs: [{ key: 'cash', label: 'Quỹ tiền mặt', perm: 'store.close|store.cash', el: () => <CashFund /> }],
  },
  {
    key: 'reviews', title: 'Đánh giá cửa hàng',
    tabs: [
      { key: 'google', label: 'Đánh giá Google', perm: 'store.review', el: (r) => <ReviewPart range={r} scope="google" /> },
      { key: 'food', label: 'Đánh giá food app', perm: 'store.review', el: (r) => <ReviewPart range={r} scope="food" /> },
      { key: 'shift', label: 'Báo cáo ca', perm: 'store.shift', el: (r) => <ShiftReports range={r} /> },
    ],
  },
  {
    key: 'utilities', title: 'Điện nước',
    tabs: [
      { key: 'utility', label: 'Điện nước', perm: 'store.utility', el: () => <Utilities /> },
      { key: 'compare', label: 'So sánh chi nhánh', perm: 'store.utility_compare', strict: true, el: () => <UtilityCompare /> },
    ],
  },
]

/** Một mục báo cáo cửa hàng (Báo cáo doanh thu, Đối soát, Quỹ tiền mặt, Đánh giá, Điện nước). */
export default function StoreSection({ section }: { section: string }) {
  const { can } = useAuth()
  const s = SECTIONS.find((x) => x.key === section)!
  const tabs = s.tabs.filter((t) => can(t.strict ? t.perm : `${t.perm}|store.view`))
  const loc = useLocation()
  // Nhớ tab đang mở: trên điện thoại chuyển app rồi quay lại, trang tải lại vẫn mở đúng tab đang nhập
  const tabKey = `store-tab:${section}`
  const [key, setKeyState] = useState(() => (loc.state as { tab?: string } | null)?.tab ?? localStorage.getItem(tabKey) ?? '')
  const setKey = (k: string) => { setKeyState(k); try { localStorage.setItem(tabKey, k) } catch { /* bỏ qua */ } }
  const cur = tabs.find((t) => t.key === key) ?? tabs[0]
  const [range, setRange] = useDateRange()
  const withRange = cur?.key === 'shift' || cur?.key === 'google' || cur?.key === 'food'
  // Sổ thu ngân, Quỹ tiền mặt, Điện nước chỉ xem từng cửa hàng: ô chi nhánh chung bỏ "Tất cả"
  const oneStore = section === 'sales' || section === 'cash' || section === 'utilities'
  return (
    <div className="stack">
      <PageHead title={s.title} controls={<>{withRange && <DateRangePicker value={range} onChange={setRange} />}{cur?.key !== 'compare' && <BranchSelect only={oneStore ? isStore : undefined} />}</>} />
      {!cur ? <Empty title="Bạn chưa được cấp mục này" hint="Nhờ chủ cấp quyền ở Quản trị → Người dùng." /> : (
        <>
          {tabs.length > 1 && (
            <div className="seg" role="tablist" aria-label="Mục báo cáo" style={{ flexWrap: 'wrap' }}>
              {tabs.map((t) => <button key={t.key} role="tab" aria-selected={t.key === cur.key} className={t.key === cur.key ? 'on' : ''} onClick={() => setKey(t.key)}>{t.label}</button>)}
            </div>
          )}
          {cur.el(range, setRange)}
        </>
      )}
    </div>
  )
}

/** Địa chỉ cũ /store: chuyển sang mục đầu tiên người này được dùng. */
export function StoreIndex() {
  const { can } = useAuth()
  const first = SECTIONS.find((s) => s.tabs.some((t) => can(`${t.perm}|store.view`)))
  return first ? <Navigate to={`/store/${first.key}`} replace /> : <Empty title="Bạn chưa được cấp mục nào" hint="Nhờ chủ cấp quyền ở Quản trị → Người dùng." />
}

// TODO(handoff): Màn hình Kiểm hàng — mới có khung trống, chưa có form và bảng dữ liệu — xin mẫu phiếu kiểm hàng đang dùng, rồi dựng form và viết migration mới
