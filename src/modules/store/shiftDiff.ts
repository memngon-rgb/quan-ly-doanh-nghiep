import type { CancelItem, CashItem, ShiftClose } from '../finance/types'

/** Một chỗ đổi giữa hai bản của cùng một ca */
export interface ShiftChange { label: string; from: string; to: string }

const METHOD: Record<string, string> = { cash: 'Tiền mặt', momo: 'MoMo', transfer: 'Chuyển khoản', grab: 'Grab', shopee: 'ShopeeFood', be: 'Be', gsm: 'Xanh SM' }
const SALE: Record<string, string> = { gross: 'Gross', discount: 'Giảm giá', commission: 'Hoa hồng', vat: 'VAT', bills: 'Số hóa đơn' }
const n = (v: number | undefined | null) => new Intl.NumberFormat('vi-VN').format(v ?? 0)
const cashList = (x: CashItem[] | undefined) => (x ?? []).map((i) => `${n(i.amount)} ${i.note}`.trim()).join('; ')
const billList = (x: CancelItem[] | undefined) => (x ?? []).map((i) => `${i.bad_no} ${n(i.bad_amount)} → ${i.good_no} ${n(i.good_amount)} ${i.reason}`.trim()).join('; ')

export function shiftDiff(a: ShiftClose, b: ShiftClose): ShiftChange[] {
  const out: ShiftChange[] = []
  const add = (label: string, from: string, to: string) => { if (from !== to) out.push({ label, from: from || '–', to: to || '–' }) }
  for (const [slip, name] of [['counter', 'Máy quầy'], ['app', 'Máy app']] as const) {
    for (const key of Object.keys(SALE) as (keyof typeof SALE)[]) {
      const k = key as 'gross' | 'discount' | 'commission' | 'vat' | 'bills'
      add(`${SALE[key]} ${name.toLowerCase()}`, n(a.sales?.[slip]?.[k]), n(b.sales?.[slip]?.[k]))
    }
  }
  add('Số dư đầu ca', n(a.open_float), n(b.open_float))
  add('Đếm trong két', n(a.cash_count), n(b.cash_count))
  for (const src of Object.keys(METHOD)) {
    const x = a.lines.find((l) => l.src === src)
    const y = b.lines.find((l) => l.src === src)
    add(`${METHOD[src]} POS`, n(x?.pos), n(y?.pos))
    // tiền mặt: số thực tế chính là tiền đếm trong két, đã so ở trên
    if (src !== 'cash') add(`${METHOD[src]} thực tế`, n(x?.app), n(y?.app))
    add(`${METHOD[src]} giải trình`, x?.reason ?? '', y?.reason ?? '')
  }
  add('Chi', cashList(a.expenses), cashList(b.expenses))
  add('Thu', cashList(a.other_income), cashList(b.other_income))
  add('Hủy bill', billList(a.cancels), billList(b.cancels))
  add('Ghi chú', a.note ?? '', b.note ?? '')
  return out
}
