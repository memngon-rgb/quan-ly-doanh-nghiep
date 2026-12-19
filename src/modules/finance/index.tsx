import { IconBook, IconCalc, IconChart, IconHome, IconSettings, IconTrend, IconWallet } from '../../core/icons'
import type { AppModule } from '../../core/types'
import Dashboard from './Dashboard'
import Counterparties from './Counterparties'
import FoodCost from './FoodCost'
import InvCost from './InvCost'
import Forecast from './Forecast'
import Ledger from './Ledger'
import Reconcile from './Reconcile'
import Revenue from './Revenue'
import PnL from './PnL'
import FinanceSettings from './Settings'

/** MÔ-ĐUN TÀI CHÍNH. Bảng dữ liệu: fin_*  ·  Quyền: finance.* */
export const financeModule: AppModule = {
  id: 'finance',
  title: 'Tài chính',
  nav: [
    { path: '/finance', label: 'Tổng quan', icon: <IconHome />, perm: 'finance.report', group: '' },
    { path: '/finance/ledger', label: 'Thu chi', icon: <IconBook />, perm: 'finance.write', group: 'Dòng tiền' },
    { path: '/finance/counterparties', label: 'Theo người nhận', icon: <IconWallet />, perm: 'finance.report', group: 'Dòng tiền' },
    { path: '/finance/revenue', label: 'Báo cáo doanh thu', icon: <IconTrend />, perm: 'finance.report', group: 'Dòng tiền' },
    { path: '/finance/reconcile', label: 'Đối soát', icon: <IconWallet />, perm: 'finance.report', group: 'Dòng tiền' },
    { path: '/finance/forecast', label: 'Dự tính', icon: <IconCalc />, perm: 'finance.report', group: 'Phân tích' },
    { path: '/finance/pnl', label: 'P&L', icon: <IconChart />, perm: 'finance.report', group: 'Phân tích' },
    { path: '/finance/food-cost', label: 'Food cost %', icon: <IconTrend />, perm: 'finance.report', group: 'Phân tích' },
    { path: '/finance/inv-cost', label: 'Giá vốn & giá nhập', icon: <IconChart />, perm: 'finance.report', group: 'Phân tích' },
    { path: '/finance/settings', label: 'Danh mục', icon: <IconSettings />, perm: 'finance.settings', group: 'Quản trị' },
  ],
  routes: [
    { path: '/finance', element: <Dashboard />, perm: 'finance.report' },
    { path: '/finance/ledger', element: <Ledger />, perm: 'finance.write' },
    { path: '/finance/counterparties', element: <Counterparties />, perm: 'finance.report' },
    { path: '/finance/revenue', element: <Revenue />, perm: 'finance.report' },
    { path: '/finance/reconcile', element: <Reconcile />, perm: 'finance.report' },
    { path: '/finance/forecast', element: <Forecast />, perm: 'finance.report' },
    { path: '/finance/pnl', element: <PnL />, perm: 'finance.report' },
    { path: '/finance/food-cost', element: <FoodCost />, perm: 'finance.report' },
    { path: '/finance/inv-cost', element: <InvCost />, perm: 'finance.report' },
    { path: '/finance/settings', element: <FinanceSettings />, perm: 'finance.settings' },
  ],
}
