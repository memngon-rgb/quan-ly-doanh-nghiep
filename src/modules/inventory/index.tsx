import { IconBox, IconChart, IconTrend } from '../../core/icons'
import type { AppModule } from '../../core/types'
import FoodCost from './FoodCost'
import InvCost from './InvCost'
import Stock from './Stock'
import StockCheck from './StockCheck'

const G = 'Kho & hàng hoá'

/**
 * MÔ-ĐUN KHO & HÀNG HOÁ: mọi thứ về hàng hoá ở một chỗ — giá vốn, giá nhập, food cost, tồn kho, kiểm hàng.
 * Bảng: inv_* (đồng bộ iPOS Inventory), fin_item_* (food cost)  ·  Quyền: dùng lại finance.report, store.overview
 */
export const inventoryModule: AppModule = {
  id: 'inventory',
  title: G,
  nav: [
    { path: '/kho/gia-von', label: 'Giá vốn & giá nhập', icon: <IconChart />, perm: 'finance.report', group: G },
    { path: '/kho/food-cost', label: 'Food cost %', icon: <IconTrend />, perm: 'finance.report', group: G },
    { path: '/kho/ton-kho', label: 'Tồn kho', icon: <IconBox />, perm: 'finance.report', group: G },
    // Kiểm hàng chưa làm: tạm chỉ quản lý thấy, không đưa cho thu ngân
    { path: '/kho/kiem-hang', label: 'Kiểm hàng', icon: <IconBox />, perm: 'store.overview', group: G },
  ],
  routes: [
    { path: '/kho/gia-von', element: <InvCost />, perm: 'finance.report' },
    { path: '/kho/food-cost', element: <FoodCost />, perm: 'finance.report' },
    { path: '/kho/ton-kho', element: <Stock />, perm: 'finance.report' },
    { path: '/kho/kiem-hang', element: <StockCheck />, perm: 'store.overview' },
  ],
}
