import { IconWallet } from '../../core/icons'
import type { AppModule } from '../../core/types'
import Advances from './Advances'

const ANY = 'payable.view|payable.edit'

/** MÔ-ĐUN TẠM ỨNG. Bảng: adv_*  ·  Dùng quyền payable.view, payable.edit */
export const advancesModule: AppModule = {
  id: 'advances',
  title: 'Tạm ứng',
  nav: [{ path: '/advances', label: 'Tạm ứng', icon: <IconWallet />, perm: ANY, group: 'Chi phí & công nợ' }],
  routes: [{ path: '/advances', element: <Advances />, perm: ANY }],
}
