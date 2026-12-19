import { useAuth } from './auth'
import type { Branch } from './types'

/**
 * Ô chọn chi nhánh dùng chung (đổi chi nhánh áp dụng cho mọi trang). Chỉ hiện khi có từ 2 chi nhánh.
 * only: trang chỉ xem từng cửa hàng (Sổ thu ngân, Quỹ tiền mặt, Điện nước) thì bỏ "Tất cả chi nhánh"
 * và các chi nhánh không phải cửa hàng; đang ở "Tất cả" thì hiện cửa hàng đầu tiên (đúng dữ liệu trang đang hiện).
 * all: vẫn giữ "Tất cả chi nhánh" (báo cáo xem gộp các cửa hàng được, như Báo cáo doanh thu, Food cost).
 */
export function BranchSelect({ only, all }: { only?: (b: Branch) => boolean; all?: boolean } = {}) {
  const { branches, branchId, setBranchId } = useAuth()
  const list = only ? branches.filter(only) : branches
  const withAll = !only || !!all
  if (list.length < 2) return null
  const value = list.some((b) => b.id === branchId) ? branchId : withAll ? '' : list[0].id
  return (
    <select className="input" style={{ width: 'auto', minHeight: 40 }} value={value} onChange={(e) => setBranchId(e.target.value)} aria-label="Chọn chi nhánh">
      {withAll && <option value="">Tất cả chi nhánh</option>}
      {list.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
    </select>
  )
}

/** Cửa hàng đang chọn ở ô chi nhánh chung; đang chọn "Tất cả" (hoặc chi nhánh không thuộc danh sách) thì lấy cửa hàng đầu tiên. */
export function pickBranch(list: { id: string }[], branchId: string): string {
  return list.some((b) => b.id === branchId) ? branchId : list[0]?.id ?? ''
}

/** Như pickBranch nhưng cho trang xem gộp được: không thuộc danh sách thì '' (tất cả). */
export function pickBranchOrAll(list: { id: string }[], branchId: string): string {
  return list.some((b) => b.id === branchId) ? branchId : ''
}
