import { addDays, today } from '../../core/format'

export interface ArInvoice {
  id: string
  customer_name: string
  customer_phone: string
  order_no: string
  kind: 'order' | 'contract'
  contract_no: string
  delivery_date: string | null
  order_date: string
  due_date: string | null
  branch_id: string | null
  total: number
  status: 'open' | 'cancelled'
  note: string
}
export interface ArPayment {
  id: string
  invoice_id: string
  amount: number
  paid_date: string
  tx_id: string | null
  note: string
}
export type NewInvoice = Omit<ArInvoice, 'id' | 'status'>
export type NewPayment = Omit<ArPayment, 'id'>

export interface ArRow {
  inv: ArInvoice
  payments: ArPayment[]
  paid: number
  owed: number
  /** Số ngày kể từ hạn hẹn trả (hoặc từ ngày đơn nếu không có hạn); âm = chưa tới hạn */
  late: number
  state: 'settled' | 'overdue' | 'open'
}

/** Quá hạn mặc định: 7 ngày kể từ ngày đơn nếu kế toán không đặt hạn trả */
export const DEFAULT_GRACE = 7

export function buildRows(invoices: ArInvoice[], payments: ArPayment[], now = today()): ArRow[] {
  const by = new Map<string, ArPayment[]>()
  payments.forEach((p) => by.set(p.invoice_id, [...(by.get(p.invoice_id) ?? []), p]))
  const dayDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000)
  return invoices.filter((i) => i.status === 'open').map((inv) => {
    const ps = (by.get(inv.id) ?? []).sort((a, b) => (a.paid_date < b.paid_date ? -1 : 1))
    const paid = ps.reduce((s, p) => s + p.amount, 0)
    const owed = Math.max(0, inv.total - paid)
    const due = inv.due_date ?? addDays(inv.order_date, DEFAULT_GRACE)
    const late = dayDiff(now, due)
    return { inv, payments: ps, paid, owed, late, state: owed === 0 ? 'settled' : late > 0 ? 'overdue' : 'open' }
  })
}

export interface ArCustomer {
  key: string
  name: string
  phone: string
  rows: ArRow[]
  owed: number
  maxLate: number
}

/** Gom theo khách (số điện thoại nếu có, không thì tên), chỉ tính đơn còn nợ */
export function groupCustomers(rows: ArRow[]): ArCustomer[] {
  const m = new Map<string, ArCustomer>()
  rows.filter((r) => r.owed > 0).forEach((r) => {
    const key = r.inv.customer_phone.trim() || r.inv.customer_name.trim().toLowerCase()
    const c = m.get(key) ?? { key, name: r.inv.customer_name, phone: r.inv.customer_phone, rows: [], owed: 0, maxLate: -9999 }
    c.rows.push(r)
    c.owed += r.owed
    c.maxLate = Math.max(c.maxLate, r.late)
    m.set(key, c)
  })
  return [...m.values()].sort((a, b) => b.maxLate - a.maxLate || b.owed - a.owed)
}
