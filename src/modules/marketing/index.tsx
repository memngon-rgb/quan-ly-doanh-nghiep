import { IconMegaphone } from '../../core/icons'
import type { AppModule } from '../../core/types'
import SocialHub from './SocialHub'

const ANY = 'mkt.view|mkt.edit'

/**
 * MÔ-ĐUN MARKETING. Bảng: mkt_*  ·  Quyền: mkt.view, mkt.edit  ·  Cấp thương hiệu (không theo chi nhánh).
 * Hiện có Social media. Sau này thêm Quảng cáo, Chiến dịch, KOL... thành các mục mới trong cùng nhóm "Marketing".
 */
export const marketingModule: AppModule = {
  id: 'marketing',
  title: 'Marketing',
  nav: [
    { path: '/marketing/social', label: 'Social media', icon: <IconMegaphone />, perm: ANY, group: 'Marketing' },
  ],
  routes: [
    { path: '/marketing/social', element: <SocialHub />, perm: ANY },
    { path: '/marketing', element: <SocialHub />, perm: ANY },
  ],
}
