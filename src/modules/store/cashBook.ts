import { addDays, vnDate } from '../../core/format'
import type { ShiftClose } from '../finance/types'
import type { CashHandover } from './api'

export type ChiItem = { label: string; sub: string; amount: number }
/** Một dòng con trong ngày: ca sáng, ca tối, hoặc tiền nộp (bàn giao cho QLVH). */
export type BookPart = { key: 'morning' | 'evening' | 'out'; label: string; thu: number; chi: number; inc: number; thuItems: ChiItem[]; items: ChiItem[] }
export type BookRow = { d: string; thu: number; chi: number; bal: number; inc: number; thuItems: ChiItem[]; items: ChiItem[]; parts: BookPart[]; has: boolean; slip?: CashHandover }

export const dm = (s: string) => vnDate(s).slice(0, 5)
/** Ngày theo giờ máy (yyyy-mm-dd) của một mốc thời gian ISO */
export const localDay = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

/** Tự xếp loại khoản thu khác theo ghi chú thu ngân gõ (không bắt chọn loại khi nhập). */
export function incomeKind(note: string): string {
  const n = note.toLowerCase()
  if (/dầu|nhớt/.test(n)) return 'Bán dầu'
  if (/truy thu|đền|bồi thường|làm vỡ|làm hư|làm mất/.test(n)) return 'Truy thu, đền bù'
  if (/thanh lý|phế liệu|ve chai|bán thùng|bán giấy|carton/.test(n)) return 'Thanh lý, phế liệu'
  return 'Thu khác'
}

/** Tiền mặt thực tế của một ca (đếm két trừ tiền lẻ đầu ca, đã trừ chi) — thu ngân nhập khi chốt ca. */
export const cashOf = (c: ShiftClose) => {
  const l = c.lines.find((x) => x.src === 'cash')
  return l?.actual ?? Math.max(0, c.cash_count - c.open_float)
}

/** Tiền rời cửa hàng vào ngày bàn giao cho QLVH (hoặc ngày QLVH nộp nếu không có bước bàn giao). */
export const outDay = (h: CashHandover) => {
  if (h.status !== 'handed' && h.status !== 'received') return null
  const iso = h.handed_at ?? h.received_at
  return iso ? localDay(iso) : h.handover_date
}

/**
 * Sổ quỹ mở từ đầu tháng có phiếu nộp đầu tiên (chưa có phiếu: đầu tháng của ngày `fallback`) và cố định ở đó,
 * nên tồn đầu kỳ của khoảng nào cũng đúng bằng tồn cuối kỳ của khoảng ngay trước.
 */
export function bookStartOf(slips: CashHandover[], fallback: string) {
  const first = slips.reduce<string | null>((m, h) => (h.status !== 'cancelled' && (!m || h.period_from < m) ? h.period_from : m), null)
  return `${(first ?? fallback).slice(0, 7)}-01`
}

/** Sổ quỹ tiền mặt của MỘT cửa hàng từ `from` đến `to`: tồn đầu, thu, chi (gồm tiền nộp), tồn từng ngày. */
export function cashBook(shifts: ShiftClose[], slips: CashHandover[], from: string, to: string, bookStart: string) {
  const live = slips.filter((h) => h.status !== 'cancelled')
  const slipOf = (d: string) => live.find((h) => h.period_from <= d && d <= h.period_to)
  // mỗi ngày: tiền mặt thực tế còn lại sau chi (net), và thu / chi riêng từng ca
  const byDay = new Map<string, { net: number; exp: number; inc: number; ca: Partial<Record<'morning' | 'evening', BookPart>> }>()
  let float = 1000000
  let latest = ''
  for (const c of shifts) {
    const v = byDay.get(c.close_date) ?? { net: 0, exp: 0, inc: 0, ca: {} }
    const exp = (c.expenses ?? []).filter((x) => x.amount > 0)
    const inc = (c.other_income ?? []).filter((x) => x.amount > 0)
    const expSum = exp.reduce((a, x) => a + x.amount, 0)
    const incSum = inc.reduce((a, x) => a + x.amount, 0)
    const net = cashOf(c)
    const label = c.shift === 'morning' ? 'Ca sáng' : 'Ca tối'
    const p = v.ca[c.shift] ?? { key: c.shift, label, thu: 0, chi: 0, inc: 0, thuItems: [], items: [] }
    const thu = net + expSum // doanh thu tiền mặt thực đếm + thu khác
    p.thu += thu; p.chi += expSum; p.inc += incSum
    if (thu - incSum) p.thuItems.push({ label: 'Doanh thu tiền mặt', sub: 'thực đếm', amount: thu - incSum })
    p.thuItems.push(...inc.map((x) => ({ label: incomeKind(x.note), sub: x.note.trim(), amount: x.amount })))
    p.items.push(...exp.map((x) => ({ label: x.note.trim() || 'Chi khác', sub: '', amount: x.amount })))
    v.ca[c.shift] = p
    v.net += net; v.exp += expSum; v.inc += incSum
    byDay.set(c.close_date, v)
    const k = `${c.close_date}${c.shift === 'evening' ? 1 : 0}`
    if (k > latest) { latest = k; float = c.open_float }
  }
  const outBy = new Map<string, CashHandover[]>()
  for (const h of live) { const d = outDay(h); if (d) outBy.set(d, [...(outBy.get(d) ?? []), h]) }
  const paidOn = (d: string) => (outBy.get(d) ?? []).reduce((a, h) => a + h.amount, 0)

  // Tồn đầu kỳ = cộng dồn tiền mặt các ngày trước kỳ, trừ các lần đã nộp trước kỳ
  let open = 0
  for (const [d, v] of byDay) if (d >= bookStart && d < from) open += v.net
  for (const [d] of outBy) if (d >= bookStart && d < from) open -= paidOn(d)

  let bal = open
  const rows: BookRow[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const v = byDay.get(d)
    const out = outBy.get(d) ?? []
    const parts: BookPart[] = [v?.ca.morning, v?.ca.evening].filter((x): x is BookPart => !!x)
    if (out.length) parts.push({ key: 'out', label: 'Nộp tiền', thu: 0, chi: paidOn(d), inc: 0, thuItems: [],
      items: out.map((h) => ({ label: `Nộp tiền phiếu ${h.slip_no}`, sub: `kỳ ${dm(h.period_from)}–${dm(h.period_to)}`, amount: h.amount })) })
    const thu = parts.reduce((a, x) => a + x.thu, 0)
    const chi = parts.reduce((a, x) => a + x.chi, 0) // chi trong ca + tiền nộp
    const inc = v?.inc ?? 0
    bal += thu - chi
    // gộp cả ngày: ghi rõ dòng nào của ca nào
    const tag = (x: BookPart, it: ChiItem) => ({ ...it, sub: x.key === 'out' ? it.sub : [x.label, it.sub].filter(Boolean).join(' · ') })
    const thuItems = parts.flatMap((x) => x.thuItems.map((it) => tag(x, it)))
    const items = parts.flatMap((x) => x.items.map((it) => tag(x, it)))
    rows.push({ d, thu, chi, bal, inc, thuItems, items, parts, has: !!v, slip: slipOf(d) })
  }
  const thu = rows.reduce((a, x) => a + x.thu, 0)
  const chi = rows.reduce((a, x) => a + x.chi, 0)
  const paid = rows.reduce((a, x) => a + paidOn(x.d), 0)
  const inc = rows.reduce((a, x) => a + x.inc, 0)
  // đã bàn giao cho QLVH nhưng QLVH chưa nộp ngân hàng / bếp tổng
  const waiting = rows.reduce((a, x) => a + (outBy.get(x.d) ?? []).filter((h) => h.status === 'handed').reduce((b, h) => b + h.amount, 0), 0)
  // cộng theo ca trong kỳ
  const byCa = (k: BookPart['key']) => rows.reduce((a, x) => { const p = x.parts.find((y) => y.key === k); return p ? { thu: a.thu + p.thu, chi: a.chi + p.chi } : a }, { thu: 0, chi: 0 })
  const sums = { morning: byCa('morning'), evening: byCa('evening'), out: byCa('out') }
  return { rows, open, thu, chi, paid, inc, waiting, sums, close: open + thu - chi, float, live, byDay, slipOf }
}
