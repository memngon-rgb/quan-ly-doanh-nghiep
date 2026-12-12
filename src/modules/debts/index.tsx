import { IconWallet } from '../../core/icons'
import type { AppModule } from '../../core/types'
import Debts from './Debts'

const ANY = 'debt.view|debt.edit'

/** MÔ-ĐUN TỔNG NỢ. Bảng: debt_*  ·  Quyền debt.view, debt.edit */
export const debtsModule: AppModule = {
  id: 'debts',
  title: 'Tổng nợ',
  nav: [{ path: '/debts', label: 'Tổng nợ', icon: <IconWallet />, perm: ANY, group: 'Chi phí & công nợ' }],
  routes: [{ path: '/debts', element: <Debts />, perm: ANY }],
}
