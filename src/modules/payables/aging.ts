import { addDays } from '../../core/format'
import type { IvtBalance, IvtLink } from './inventory'
import type { PartnerAccount, PayOrder } from './logic'

/**
 * TUỔI NỢ VÀ LỊCH TRẢ NCC (ƯỚC TÍNH)
 * File Inventory chỉ có số tổng theo kỳ (đầu kỳ, tiền mua, trả hàng, thanh toán, cuối kỳ), không có từng hóa đơn.
 * Hai giả định, ghi rõ trên màn hình:
 *  1. Trả nợ cũ trước (FIFO): tiền trả trừ vào nợ đầu kỳ trước, phần còn lại mới trừ vào hàng mua trong kỳ.
 *  2. Hàng mua đều các ngày trong kỳ: nợ trong kỳ còn lại là hàng của những ngày cuối kỳ.
 * Hạn của một ngày mua = ngày mua + số ngày được nợ.
 */

export type Priority = 1 | 2 | 3
export const PRIORITY_LABEL: Record<Priority, string> = { 1: 'Ưu tiên', 2: 'Thường', 3: 'Có thể lùi' }
export interface Term { code: string; term_days: number; priority: Priority; note: string }
/** Dòng có code '*' là hạn mặc định cho NCC chưa đặt riêng */
export const DEFAULT_CODE = '*'
export const FALLBACK_TERM = 30

const DAY = 86_400_000
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY)

export function termOf(code: string, terms: Term[]): Term {
  const own = terms.find((t) => t.code === code)
  if (own) return own
  const def = terms.find((t) => t.code === DEFAULT_CODE)
  return { code, term_days: def?.term_days ?? FALLBACK_TERM, priority: 2, note: '' }
}

export interface Aging {
  code: string
  name: string
  term: number
  priority: Priority
  /** Còn nợ hiện tại = cuối kỳ Inventory − đã trả sau ngày chốt */
  now: number
  paidSince: number
  /** Nợ từ trước đầu kỳ chưa trả hết */
  old: number
  /** Nợ hàng mua trong kỳ còn lại, là hàng của các ngày [freshFrom, asOf] */
  fresh: number
  freshFrom: string
  rate: number
  oldDue: string
  periodFrom: string
  asOf: string
  /** Kỳ chưa có ngày đầu kỳ thật: đang tạm tính từ ngày 1 của tháng */
  guessedPeriod: boolean
}

/** periodFrom: ngày đầu kỳ của file; paidSince: tiền đã trả NCC đó sau ngày chốt (từ lệnh đã chi) */
export function buildAging(b: IvtBalance, term: Term, paidSince: number): Aging {
  const guessedPeriod = !b.period_from
  const periodFrom = b.period_from ?? `${b.as_of.slice(0, 7)}-01`
  const len = Math.max(1, days(periodFrom, b.as_of) + 1)
  const net = Math.max(0, b.purchases - b.returns)
  const rate = net / len
  const closing = Math.max(0, b.closing)
  let old = Math.min(closing, Math.max(0, b.opening - b.payments))
  let fresh = closing - old
  let left = Math.max(0, paidSince)
  const cut = Math.min(old, left); old -= cut; left -= cut
  fresh = Math.max(0, fresh - left)
  // Hàng mua đều: phần nợ trong kỳ còn lại tương ứng với fresh/rate ngày cuối kỳ (không quá độ dài kỳ)
  const span = rate > 0 ? Math.min(len, fresh / rate) : len
  const freshFrom = addDays(b.as_of, -Math.ceil(span) + 1)
  return {
    code: b.code, name: b.name, term: term.term_days, priority: term.priority,
    now: old + fresh, paidSince: Math.min(paidSince, closing), old, fresh, freshFrom,
    rate: fresh > 0 ? fresh / Math.max(1, days(freshFrom, b.as_of) + 1) : 0,
    oldDue: addDays(periodFrom, term.term_days - 1), periodFrom, asOf: b.as_of, guessedPeriod,
  }
}

/** Số tiền đã đến hạn tính đến hết ngày `date` (gồm cả phần quá hạn) */
export function dueBy(a: Aging, date: string): number {
  let s = a.oldDue <= date ? a.old : 0
  if (a.fresh > 0) {
    // Hàng mua ngày d đến hạn ngày d + term → các ngày mua ≤ date − term đã đến hạn
    const lastBuy = addDays(date, -a.term)
    if (lastBuy >= a.freshFrom) {
      const n = Math.min(days(a.freshFrom, lastBuy) + 1, days(a.freshFrom, a.asOf) + 1)
      s += Math.min(a.fresh, n * a.rate)
    }
  }
  return Math.round(Math.min(a.now, s))
}

/** Quá hạn = đến hạn trước hôm nay mà chưa trả; số ngày quá hạn lâu nhất của khoản đó */
export function overdue(a: Aging, todayIso: string): { amount: number; maxDays: number } {
  const amount = dueBy(a, addDays(todayIso, -1))
  if (!amount) return { amount: 0, maxDays: 0 }
  const first = a.old > 0 ? a.oldDue : addDays(a.freshFrom, a.term)
  return { amount, maxDays: Math.max(1, days(first, todayIso)) }
}

/** Khoản nợ phải trả được gom theo đợt hạn để chia vào lịch trả */
export interface DueChunk { code: string; name: string; priority: Priority; due: string; amount: number }

export interface PlanLine { code: string; name: string; priority: Priority; amount: number; due: string; late: boolean }
export interface PlanWeek {
  from: string
  to: string
  budget: number
  paid: number
  lines: PlanLine[]
  /** Đã đến hạn nhưng chưa đủ tiền trả, dồn sang tuần sau */
  unpaid: number
}

/**
 * Chia tiền trả theo tuần. Mỗi tuần: tiền có = tiền dư tuần trước + ngân sách tuần (tuần đầu cộng thêm tiền có sẵn).
 * Thứ tự trả: khoản đã quá hạn trước, rồi khoản đến hạn trong tuần; cùng nhóm thì NCC ưu tiên trước, rồi hạn sớm trước.
 */
export function buildPlan(rows: Aging[], todayIso: string, opts: { cash: number; weekly: number; weeks: number }): PlanWeek[] {
  const queue: DueChunk[] = []
  const take = new Map<string, number>() // đã đưa vào hàng chờ đến mốc nào
  const out: PlanWeek[] = []
  let carry = Math.max(0, opts.cash)
  for (let w = 0; w < opts.weeks; w++) {
    const from = addDays(todayIso, w * 7)
    const to = addDays(from, 6)
    for (const a of rows) {
      const upto = dueBy(a, to)
      const before = take.get(a.code) ?? 0
      if (upto > before) {
        // Tuần đầu: phần đã đến hạn trước hôm nay tách riêng để biết là quá hạn
        const late = w === 0 ? Math.min(upto, dueBy(a, addDays(todayIso, -1))) - before : 0
        if (late > 0) queue.push({ code: a.code, name: a.name, priority: a.priority, due: addDays(todayIso, -1), amount: late })
        const rest = upto - before - Math.max(0, late)
        if (rest > 0) queue.push({ code: a.code, name: a.name, priority: a.priority, due: to, amount: rest })
        take.set(a.code, upto)
      }
    }
    queue.sort((x, y) => Number(x.due >= from) - Number(y.due >= from) || x.priority - y.priority || x.due.localeCompare(y.due))
    const budget = carry + Math.max(0, opts.weekly)
    let money = budget
    const lines = new Map<string, PlanLine>()
    for (const c of queue) {
      if (money <= 0) break
      const pay = Math.min(money, c.amount)
      if (pay <= 0) continue
      c.amount -= pay; money -= pay
      const late = c.due < from
      const key = `${c.code}|${late}`
      const l = lines.get(key) ?? { code: c.code, name: c.name, priority: c.priority, amount: 0, due: c.due, late }
      l.amount += pay
      if (c.due < l.due) l.due = c.due
      lines.set(key, l)
    }
    for (let i = queue.length - 1; i >= 0; i--) if (queue[i].amount <= 0) queue.splice(i, 1)
    // Khoản chưa trả được đã qua hạn ở tuần sau nên giữ nguyên ngày hạn cũ
    const unpaid = queue.reduce((s, c) => s + c.amount, 0)
    carry = money
    out.push({ from, to, budget, paid: budget - money, lines: [...lines.values()].sort((x, y) => Number(y.late) - Number(x.late) || x.priority - y.priority || y.amount - x.amount), unpaid })
  }
  return out
}

/** Bình quân mỗi tuần của các khoản trong `weeks` tuần gần nhất (không tính hôm nay) */
export function weeklyAvg(items: { date: string; amount: number }[], todayIso: string, weeks: number): number {
  const from = addDays(todayIso, -weeks * 7)
  const sum = items.filter((x) => x.date >= from && x.date < todayIso).reduce((s, x) => s + x.amount, 0)
  return Math.round(sum / weeks)
}

/** Tuổi nợ của mọi NCC còn nợ theo lần chốt mới nhất, đã trừ lệnh đã chi sau ngày chốt của người nhận được gắn với NCC đó */
export function agingRows(balances: IvtBalance[], terms: Term[], links: IvtLink[], accounts: PartnerAccount[], orders: PayOrder[]): Aging[] {
  const codeOfPartner = new Map(links.map((l) => [l.partner_id, l.code]))
  const codeOfAccount = new Map(accounts.map((a) => [a.account_no, codeOfPartner.get(a.partner_id)]))
  const paid = new Map<string, number>()
  const asOf = balances[0]?.as_of ?? ''
  for (const o of orders) {
    if (o.status !== 'paid' || !o.paid_date || o.paid_date <= asOf) continue
    const code = codeOfAccount.get(o.account_no)
    if (code) paid.set(code, (paid.get(code) ?? 0) + Number(o.amount))
  }
  return balances.filter((b) => b.closing > 0).map((b) => buildAging(b, termOf(b.code, terms), paid.get(b.code) ?? 0))
}
