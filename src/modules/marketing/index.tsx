import { IconMegaphone, IconTrend } from '../../core/icons'
import type { AppModule } from '../../core/types'
import Campaigns from './campaigns/Campaigns'
import ContentReview from './content/ContentReview'
import DailyReport from './daily/DailyReport'
import SocialHub from './SocialHub'

const ANY = 'mkt.view|mkt.edit'

/**
 * MÔ-ĐUN MARKETING. Bảng: mkt_*  ·  Quyền: mkt.view, mkt.edit  ·  Cấp thương hiệu (không theo chi nhánh).
 * Hiện có Báo cáo ngày (doanh thu iPOS), Deal & món mới và Social media. Sau này thêm Quảng cáo, Chiến dịch, KOL... thành các mục mới trong cùng nhóm "Marketing".
 */
export const marketingModule: AppModule = {
  id: 'marketing',
  title: 'Marketing',
  nav: [
    { path: '/marketing/content', label: 'Duyệt content', icon: <IconMegaphone />, perm: ANY, group: 'Marketing' },
    { path: '/marketing/daily', label: 'Báo cáo ngày', icon: <IconTrend />, perm: ANY, group: 'Marketing' },
    { path: '/marketing/campaigns', label: 'Deal & món mới', icon: <IconTrend />, perm: ANY, group: 'Marketing' },
    { path: '/marketing/social', label: 'Social media', icon: <IconMegaphone />, perm: ANY, group: 'Marketing' },
  ],
  routes: [
    { path: '/marketing/content', element: <ContentReview />, perm: ANY },
    { path: '/marketing/daily', element: <DailyReport />, perm: ANY },
    { path: '/marketing/campaigns', element: <Campaigns />, perm: ANY },
    { path: '/marketing/social', element: <SocialHub />, perm: ANY },
    { path: '/marketing', element: <DailyReport />, perm: ANY },
  ],
}
