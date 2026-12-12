import { isDemo, sb } from '../../core/supabase'
import { loadTable, saveTable, uid } from '../../core/demo'
import type { Debt, Entry, NewDebt, NewEntry } from './logic'

async function all<T>(table: string, order: string): Promise<T[]> {
  const out: T[] = []
  for (let page = 0; ; page++) {
    const { data, error } = await sb().from(table).select('*').order(order).range(page * 1000, page * 1000 + 999)
    if (error) throw error
    out.push(...(data as T[]))
    if ((data?.length ?? 0) < 1000) break
  }
  return out
}

export const listDebts = async (): Promise<Debt[]> =>
  isDemo ? loadTable<Debt>('debt_accounts', () => []) : (await all<Debt>('debt_accounts', 'created_at')).map((d) => ({ ...d, period_amount: Number(d.period_amount) }))
export const listEntries = async (): Promise<Entry[]> =>
  isDemo ? loadTable<Entry>('debt_entries', () => []) : (await all<Entry>('debt_entries', 'entry_date')).map((e) => ({ ...e, amount: Number(e.amount) }))

export async function saveDebt(d: NewDebt, id?: string): Promise<string> {
  if (isDemo) {
    const rows = loadTable<Debt>('debt_accounts', () => [])
    const newId = id ?? uid()
    saveTable('debt_accounts', id ? rows.map((r) => (r.id === id ? { ...r, ...d } : r)) : [...rows, { ...d, id: newId, status: 'open' as const }])
    return newId
  }
  const q = id ? sb().from('debt_accounts').update(d).eq('id', id) : sb().from('debt_accounts').insert(d)
  const { data, error } = await q.select('id').single()
  if (error) throw error
  return (data as { id: string }).id
}

export async function addEntry(e: NewEntry): Promise<void> {
  if (isDemo) {
    saveTable('debt_entries', [...loadTable<Entry>('debt_entries', () => []), { ...e, id: uid() }])
    return
  }
  const { error } = await sb().from('debt_entries').insert(e)
  if (error) throw error
}

export async function deleteEntry(id: string): Promise<void> {
  if (isDemo) {
    saveTable('debt_entries', loadTable<Entry>('debt_entries', () => []).filter((x) => x.id !== id))
    return
  }
  const { error } = await sb().from('debt_entries').delete().eq('id', id)
  if (error) throw error
}
