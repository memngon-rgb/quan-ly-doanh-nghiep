export interface Advance {
  id: string
  person_name: string
  amount: number
  advance_date: string
  purpose: string
  tx_id: string | null
  status: 'open' | 'cancelled'
  note: string
}
export type NewAdvance = Omit<Advance, 'id' | 'status'>

export interface AdvItem {
  id: string
  advance_id: string
  spent_date: string
  amount: number
  description: string
  category_id: string | null
  branch_id: string | null
  pay_order_id: string | null
  note: string
}
export type NewItem = Omit<AdvItem, 'id'>

export type AdvState = 'open' | 'settled' | 'over'

export interface AdvRow {
  adv: Advance
  items: AdvItem[]
  spent: number
  /** Còn phải quyết toán (dương) hoặc chi vượt, công ty còn nợ người ứng (âm). */
  left: number
  state: AdvState
}

/** Ghép các khoản chi vào từng khoản tạm ứng; bỏ khoản đã hủy. */
export function buildRows(advs: Advance[], items: AdvItem[]): AdvRow[] {
  const by = new Map<string, AdvItem[]>()
  for (const i of items) by.set(i.advance_id, [...(by.get(i.advance_id) ?? []), i])
  return advs
    .filter((a) => a.status === 'open')
    .map((adv) => {
      const its = (by.get(adv.id) ?? []).sort((x, y) => x.spent_date.localeCompare(y.spent_date))
      const spent = its.reduce((s, i) => s + i.amount, 0)
      const left = adv.amount - spent
      return { adv, items: its, spent, left, state: (left > 0 ? 'open' : left === 0 ? 'settled' : 'over') as AdvState }
    })
    .sort((a, b) => b.adv.advance_date.localeCompare(a.adv.advance_date))
}

export interface PersonGroup {
  key: string
  name: string
  rows: AdvRow[]
  amount: number
  spent: number
  left: number
}

/** Gom các khoản tạm ứng theo người nhận (không phân biệt hoa thường, khoảng trắng). */
export function groupByPerson(rows: AdvRow[]): PersonGroup[] {
  const m = new Map<string, PersonGroup>()
  for (const r of rows) {
    const key = r.adv.person_name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()
    const g = m.get(key) ?? { key, name: r.adv.person_name.trim(), rows: [], amount: 0, spent: 0, left: 0 }
    g.rows.push(r)
    g.amount += r.adv.amount
    g.spent += r.spent
    g.left += r.left
    m.set(key, g)
  }
  return [...m.values()].sort((a, b) => b.left - a.left || a.name.localeCompare(b.name, 'vi'))
}
