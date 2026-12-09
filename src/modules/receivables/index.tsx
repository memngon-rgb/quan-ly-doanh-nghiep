import { IconWallet } from '../../core/icons'
import type { AppModule } from '../../core/types'
import Receivables from './Receivables'

const ANY = 'receivable.view|receivable.edit'

/** MÔ-ĐUN PHẢI THU KHÁCH HÀNG. Bảng: ar_*  ·  Quyền: receivable.view, receivable.edit */
export const receivablesModule: AppModule = {
  id: 'receivables',
  title: 'Phải thu khách',
  nav: [{ path: '/receivables', label: 'Phải thu khách', icon: <IconWallet />, perm: ANY, group: 'Chi phí & công nợ' }],
  routes: [{ path: '/receivables', element: <Receivables />, perm: ANY }],
}
