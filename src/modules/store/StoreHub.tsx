import { useState, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../../core/auth'
import { DateRangePicker, useDateRange, type Range } from '../../core/DateRange'
import { BranchSelect } from '../../core/BranchSelect'
import { Empty, PageHead } from '../../core/ui'
import AppReviews from './AppReviews'
import CustomerReviews from './CustomerReviews'
import ShiftReports from './ShiftReports'
import { ActualsPanel } from '../finance/Actuals'
import ShiftCloseForm from './ShiftClose'
import Utilities from './Utilities'
import CashFund from './CashFund'

function Revenue({ range, setRange }: { range: Range; setRange: (r: Range) => void }) {
  const { branchId } = useAuth()
  return <ActualsPanel range={range} branchId={branchId} onRange={setRange} />
}

type Tab = { key: string; label: string; perm: string; el: (range: Range, setRange: (r: Range) => void) => ReactNode }

/** Các mục của nhóm "Báo cáo cửa hàng" trên menu; mỗi mục có một hay vài tab, tab nào chỉ hiện khi có quyền. */
export const SECTIONS: { key: string; title: string; tabs: Tab[] }[] = [
  {
    key: 'sales', title: 'Doanh thu & Thu chi',
    tabs: [
      { key: 'close', label: 'Sổ thu ngân', perm: 'store.close', el: () => <ShiftCloseForm /> },
      { key: 'cash', label: 'Quỹ tiền mặt', perm: 'store.close|store.cash', el: () => <CashFund /> },
      { key: 'revenue', label: 'Đối soát cửa hàng', perm: 'store.revenue', el: (r, set) => <Revenue range={r} setRange={set} /> },
    ],
  },
  {
    key: 'reviews', title: 'Đánh giá cửa hàng',
    tabs: [
      { key: 'customer', label: 'Đánh giá khách', perm: 'store.review', el: (r) => <CustomerReviews range={r} /> },
      { key: 'review', label: 'Số đánh giá mỗi ngày', perm: 'store.review', el: (r) => <AppReviews range={r} /> },
      { key: 'shift', label: 'Báo cáo ca', perm: 'store.shift', el: (r) => <ShiftReports range={r} /> },
    ],
  },
  {
    key: 'utilities', title: 'Điện nước',
    tabs: [{ key: 'utility', label: 'Điện nước', perm: 'store.utility', el: () => <Utilities /> }],
  },
]

/** Một mục báo cáo cửa hàng (Doanh thu & Thu chi, Đánh giá, Điện nước). */
export default function StoreSection({ section }: { section: string }) {
  const { can } = useAuth()
  const s = SECTIONS.find((x) => x.key === section)!
  const tabs = s.tabs.filter((t) => can(`${t.perm}|store.view`))
  const loc = useLocation()
  const [key, setKey] = useState((loc.state as { tab?: string } | null)?.tab ?? '')
  const cur = tabs.find((t) => t.key === key) ?? tabs[0]
  const [range, setRange] = useDateRange()
  const withRange = cur?.key === 'shift' || cur?.key === 'review' || cur?.key === 'customer'
  return (
    <div className="stack">
      <PageHead title={s.title} controls={<>{withRange && <DateRangePicker value={range} onChange={setRange} />}<BranchSelect /></>} />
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
export function StockCheck() {
  return (
    <div className="stack">
      <PageHead title="Kiểm hàng" />
      <Empty title="Mục này chưa làm" hint="Gửi mẫu phiếu kiểm hàng đang dùng để dựng form." />
    </div>
  )
}
