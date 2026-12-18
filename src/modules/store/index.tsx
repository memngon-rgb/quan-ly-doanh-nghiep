import { IconBolt, IconBox, IconCalc, IconHome, IconReceipt, IconStar, IconWallet } from '../../core/icons'
import type { AppModule } from '../../core/types'
import StoreSection, { StockCheck, StoreIndex } from './StoreHub'
import StoreOverview from './Overview'

const ANY = 'store.shift|store.review|store.revenue|store.close|store.cash|store.utility|store.view'
const SALES = 'store.close|store.view'
const RECON = 'store.revenue|store.view'
const CASH = 'store.close|store.cash|store.view'
const REVIEWS = 'store.review|store.shift|store.view'
const UTILITIES = 'store.utility|store.view'

/** MÔ-ĐUN BÁO CÁO CỬA HÀNG. Bảng: store_*  ·  Quyền: store.* (mỗi tab một quyền, store.overview cho Tổng quan) */
export const storeModule: AppModule = {
  id: 'store',
  title: 'Báo cáo cửa hàng',
  nav: [
    { path: '/store/overview', label: 'Tổng quan cửa hàng', icon: <IconHome />, perm: ANY },
    { path: '/store/sales', label: 'Báo cáo doanh thu', icon: <IconReceipt />, perm: SALES },
    { path: '/store/recon', label: 'Đối soát cửa hàng', icon: <IconCalc />, perm: RECON },
    { path: '/store/cash', label: 'Quỹ tiền mặt', icon: <IconWallet />, perm: CASH },
    { path: '/store/reviews', label: 'Đánh giá cửa hàng', icon: <IconStar />, perm: REVIEWS },
    { path: '/store/utilities', label: 'Điện nước', icon: <IconBolt />, perm: UTILITIES },
    // Kiểm hàng chưa làm: tạm chỉ quản lý thấy, không đưa cho thu ngân
    { path: '/store/stock', label: 'Kiểm hàng', icon: <IconBox />, perm: 'store.overview' },
  ],
  routes: [
    { path: '/store/overview', element: <StoreOverview />, perm: ANY },
    { path: '/store', element: <StoreIndex />, perm: ANY },
    { path: '/store/sales', element: <StoreSection key="sales" section="sales" />, perm: SALES },
    { path: '/store/recon', element: <StoreSection key="recon" section="recon" />, perm: RECON },
    { path: '/store/cash', element: <StoreSection key="cash" section="cash" />, perm: CASH },
    { path: '/store/reviews', element: <StoreSection key="reviews" section="reviews" />, perm: REVIEWS },
    { path: '/store/utilities', element: <StoreSection key="utilities" section="utilities" />, perm: UTILITIES },
    { path: '/store/stock', element: <StockCheck />, perm: 'store.overview' },
  ],
}
