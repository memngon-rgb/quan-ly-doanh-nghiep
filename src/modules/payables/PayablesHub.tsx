import { useState } from 'react'
import { useAuth } from '../../core/auth'
import { addDays, today } from '../../core/format'
import { ErrorBox, Loading, PageHead, useAsync } from '../../core/ui'
import { listTx } from '../finance/api'
import type { Tx } from '../finance/types'
import { listAccounts, listOrders, listPartners } from './api'
import DebtTab from './DebtTab'
import InventoryTab from './InventoryTab'
import PartnersTab from './PartnersTab'
import PlanTab from './PlanTab'

/**
 * Hai mục dùng chung dữ liệu lệnh chi: Công nợ NCC (hàng hóa) và Chi phí vận hành (lương, mặt bằng, vận chuyển...).
 * Sau này gộp công nợ NCC với mục Kho (mua hàng, nhập kho, thanh toán).
 */
export default function PayablesHub({ scope }: { scope: 'goods' | 'operating' }) {
  const { can } = useAuth()
  const canEdit = can('payable.edit')
  const op = scope === 'operating'
  const [tab, setTab] = useState<'ivt' | 'plan' | 'debt' | 'partners'>(op ? 'debt' : 'ivt')
  const d = useAsync(async () => {
    const [orders, partners, accounts] = await Promise.all([listOrders(), listPartners(), listAccounts()])
    // Sổ chi dùng để đối chiếu lệnh đã chi; người không có quyền xem sổ thì bỏ qua phần này
    let txs: Tx[] = []
    try { txs = await listTx('', addDays(today(), -240), today()) } catch { txs = [] }
    return { orders, partners, accounts, txs }
  }, [])

  return (
    <div className="stack">
      <PageHead
        title={op ? 'Chi phí vận hành' : 'Công nợ nhà cung cấp'}
        sub={op ? 'Lương, thuê mặt bằng, vận chuyển, tạm ứng: các lệnh chi chờ duyệt và đã chi, gom theo đối tác và nhóm chi phí.' : 'Nợ hàng hóa tính theo Inventory (từ lúc nhận hàng). Lệnh chuyển tiền là bước trả, tự đối chiếu với sao kê.'} />
      <div className="seg" role="tablist" aria-label="Mục" style={{ alignSelf: 'flex-start' }}>
        {!op && <button role="tab" aria-selected={tab === 'ivt'} className={tab === 'ivt' ? 'on' : ''} onClick={() => setTab('ivt')}>Còn nợ</button>}
        {!op && <button role="tab" aria-selected={tab === 'plan'} className={tab === 'plan' ? 'on' : ''} onClick={() => setTab('plan')}>Lịch trả</button>}
        <button role="tab" aria-selected={tab === 'debt'} className={tab === 'debt' ? 'on' : ''} onClick={() => setTab('debt')}>{op ? 'Chi phí' : 'Lệnh chuyển tiền'}</button>
        <button role="tab" aria-selected={tab === 'partners'} className={tab === 'partners' ? 'on' : ''} onClick={() => setTab('partners')}>{op ? 'Đối tác' : 'Nhà cung cấp'}</button>
      </div>
      {d.loading && !d.data ? <Loading /> : d.error || !d.data ? <ErrorBox error={d.error} retry={d.reload} /> : tab === 'ivt'
        ? <InventoryTab data={d.data} canEdit={canEdit} />
        : tab === 'plan'
        ? <PlanTab data={d.data} />
        : tab === 'debt'
        ? <DebtTab data={d.data} reload={d.reload} canEdit={canEdit} scope={scope} goPartners={() => setTab('partners')} />
        : <PartnersTab data={d.data} reload={d.reload} canEdit={canEdit} kindFilter={op ? 'operating' : 'supplier'} />}
    </div>
  )
}
