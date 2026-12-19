import { Navigate } from 'react-router-dom'
import { IconBox, IconChart, IconTrend } from '../../core/icons'
import type { AppModule } from '../../core/types'
import GiaNvl from './GiaNvl'
import GiaVon from './GiaVon'
import TongQuan from './TongQuan'

const G = 'Kho & hàng hoá'

/**
 * MÔ-ĐUN KHO & HÀNG HOÁ, 3 trang:
 *  - Tổng quan hàng hoá: food cost, nhập hàng, tồn kho, NVL tăng giá, công thức mới
 *  - Giá NVL: giá nhập từng đợt + giá vốn NVL, bán thành phẩm
 *  - Giá vốn & food cost: từng món — giá bán, giá vốn, % cost, biến động
 * Giá vốn duy nhất = iPOS Inventory (bảng inv_*, view v_item_food_cost từ 0045). Quyền: finance.report
 */
export const inventoryModule: AppModule = {
  id: 'inventory',
  title: G,
  nav: [
    { path: '/kho/tong-quan', label: 'Tổng quan hàng hoá', icon: <IconBox />, perm: 'finance.report', group: G },
    { path: '/kho/gia-nvl', label: 'Giá nguyên vật liệu', icon: <IconChart />, perm: 'finance.report', group: G },
    { path: '/kho/gia-von', label: 'Giá vốn & food cost', icon: <IconTrend />, perm: 'finance.report', group: G },
  ],
  routes: [
    { path: '/kho/tong-quan', element: <TongQuan />, perm: 'finance.report' },
    { path: '/kho/gia-nvl', element: <GiaNvl />, perm: 'finance.report' },
    { path: '/kho/gia-von', element: <GiaVon />, perm: 'finance.report' },
    // đường cũ tự chuyển
    { path: '/kho/food-cost', element: <Navigate to="/kho/gia-von" replace />, perm: 'finance.report' },
    { path: '/kho/ton-kho', element: <Navigate to="/kho/tong-quan" replace />, perm: 'finance.report' },
    { path: '/kho/kiem-hang', element: <Navigate to="/kho/tong-quan" replace />, perm: 'finance.report' },
  ],
}
