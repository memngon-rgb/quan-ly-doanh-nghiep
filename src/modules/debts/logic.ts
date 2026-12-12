import { addDays } from '../../core/format'

// TODO(handoff): Trang Tổng nợ — chưa có khoản chi hộ công ty chưa hoàn và chưa có kế hoạch trả nợ theo dòng tiền — chốt số chi hộ với chủ, rồi dựng lịch trả từ due30/nextDue so với tiền về dự kiến
export type DebtGroup = 'state' | 'loan' | 'family' | 'salary_rent' | 'other'
export const GROUP_LABEL: Record<DebtGroup, string> = {
  state: 'Thuế và bảo hiểm', loan: 'Vay và thẻ', family: 'Người thân', salary_rent: 'Lương và mặt bằng', other: 'Nhà cung cấp và chi phí',
}
export type Schedule = 'daily' | 'monthly' | 'overdue' | 'none'
export const SCHEDULE_LABEL: Record<Schedule, string> = {
  daily: 'Bị trừ mỗi ngày', monthly: 'Trả hằng tháng', overdue: 'Đang quá hạn', none: 'Chưa có lịch trả',
}

export interface Debt {
  id: string
  name: string
  grp: DebtGroup
  schedule: Schedule
  period_amount: number
  due_day: number | null
  note: string
  status: 'open' | 'closed'
  /** 'inventory': số còn nợ lấy theo lần nhập công nợ Inventory mới nhất */
  source?: 'manual' | 'inventory'
}
export type NewDebt = Omit<Debt, 'id' | 'status' | 'source'>

export type EntryKind = 'opening' | 'charge' | 'payment'
export const ENTRY_LABEL: Record<EntryKind, string> = { opening: 'Số chốt ban đầu', charge: 'Phát sinh thêm', payment: 'Đã trả' }
export interface Entry {
  id: string
  debt_id: string
  entry_date: string
  kind: EntryKind
  amount: number
  note: string
  tx_id: string | null
}
export type NewEntry = Omit<Entry, 'id'>

export interface DebtRow {
  debt: Debt
  entries: Entry[]
  balance: number
  /** Số đã tự trừ theo lịch hằng ngày (ước tính, chưa phải từng giao dịch). */
  autoPaid: number
  overdue: number
  due30: number
  nextDue: string | null
  hasData: boolean
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

/** Ngày trả kế tiếp (từ hôm nay) của lịch hằng tháng; tháng thiếu ngày thì lấy ngày cuối tháng. */
export function nextMonthly(day: number, todayIso: string): string {
  const [y, m] = todayIso.split('-').map(Number)
  for (let k = 0; k < 3; k++) {
    const last = new Date(Date.UTC(y, m - 1 + k + 1, 0)).getUTCDate()
    const d = new Date(Date.UTC(y, m - 1 + k, Math.min(day, last))).toISOString().slice(0, 10)
    if (d >= todayIso) return d
  }
  return todayIso
}

export function buildRow(debt: Debt, all: Entry[], todayIso: string): DebtRow {
  const entries = all.filter((e) => e.debt_id === debt.id).sort((a, b) => a.entry_date.localeCompare(b.entry_date))
  const sum = (k: EntryKind) => entries.filter((e) => e.kind === k).reduce((s, e) => s + e.amount, 0)
  let balance = sum('opening') + sum('charge') - sum('payment')
  let autoPaid = 0
  if (debt.schedule === 'daily' && debt.period_amount > 0) {
    const opening = entries.find((e) => e.kind === 'opening')
    // Chỉ tính các ngày đã trọn vẹn sau ngày chốt số
    const days = opening ? Math.max(0, daysBetween(opening.entry_date, todayIso) - 1) : 0
    autoPaid = Math.min(Math.max(0, balance), days * debt.period_amount)
    balance -= autoPaid
  }
  const left = Math.max(0, balance)
  let overdue = 0, due30 = 0
  let nextDue: string | null = null
  if (left > 0) {
    if (debt.schedule === 'overdue') overdue = left
    if (debt.schedule === 'daily') { due30 = Math.min(left, 30 * debt.period_amount); nextDue = todayIso }
    if (debt.schedule === 'monthly' && debt.due_day) {
      nextDue = nextMonthly(debt.due_day, todayIso)
      // Đã ghi trả trong 20 ngày trước hạn thì coi như kỳ này xong
      const paid = entries.some((e) => e.kind === 'payment' && e.entry_date >= addDays(nextDue!, -20))
      if (paid) nextDue = nextMonthly(debt.due_day, addDays(nextDue, 1))
      if (nextDue <= addDays(todayIso, 30)) due30 = debt.period_amount > 0 ? Math.min(left, debt.period_amount) : left
    }
  }
  return { debt, entries, balance, autoPaid, overdue, due30, nextDue, hasData: entries.length > 0 }
}
