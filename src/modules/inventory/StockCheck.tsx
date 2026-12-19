import { Empty, PageHead } from '../../core/ui'

/** Kiểm hàng: chưa làm, chờ mẫu phiếu kiểm hàng đang dùng. Tạm chỉ quản lý thấy. */
export default function StockCheck() {
  return (
    <div className="stack">
      <PageHead title="Kiểm hàng" />
      <Empty title="Mục này chưa làm" hint="Gửi mẫu phiếu kiểm hàng đang dùng để dựng form." />
    </div>
  )
}
