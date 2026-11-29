import { IconBook, IconHome } from '../../core/icons'
import type { AppModule } from '../../core/types'
import StoreHub from './StoreHub'
import StoreOverview from './Overview'

const ANY = 'store.shift|store.review|store.revenue|store.utility|store.view'

/** MÔ-ĐUN BÁO CÁO CỬA HÀNG. Bảng: store_*  ·  Quyền: store.* (mỗi tab một quyền, store.overview cho Tổng quan) */
export const storeModule: AppModule = {
  id: 'store',
  title: 'Cửa hàng',
  nav: [
    { path: '/store/overview', label: 'Tổng quan cửa hàng', icon: <IconHome />, perm: 'store.overview' },
    { path: '/store', label: 'Báo cáo cửa hàng', icon: <IconBook />, perm: ANY },
  ],
  routes: [
    { path: '/store/overview', element: <StoreOverview />, perm: 'store.overview' },
    { path: '/store', element: <StoreHub />, perm: ANY },
  ],
}
