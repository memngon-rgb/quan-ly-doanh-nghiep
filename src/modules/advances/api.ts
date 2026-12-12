import { isDemo, sb } from '../../core/supabase'
import { loadTable, saveTable, uid } from '../../core/demo'
import type { AdvItem, Advance, NewAdvance, NewItem } from './logic'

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

export const listAdvances = (): Promise<Advance[]> =>
  isDemo ? Promise.resolve(loadTable<Advance>('adv_advances', () => [])) : all<Advance>('adv_advances', 'advance_date')
export const listItems = (): Promise<AdvItem[]> =>
  isDemo ? Promise.resolve(loadTable<AdvItem>('adv_items', () => [])) : all<AdvItem>('adv_items', 'spent_date')

export async function addAdvance(a: NewAdvance): Promise<void> {
  if (isDemo) {
    saveTable('adv_advances', [...loadTable<Advance>('adv_advances', () => []), { ...a, id: uid(), status: 'open' as const }])
    return
  }
  const { error } = await sb().from('adv_advances').insert(a)
  if (error) throw error
}

export async function updateAdvance(id: string, patch: Partial<NewAdvance>): Promise<void> {
  if (isDemo) {
    saveTable('adv_advances', loadTable<Advance>('adv_advances', () => []).map((x) => (x.id === id ? { ...x, ...patch } : x)))
    return
  }
  const { error } = await sb().from('adv_advances').update(patch).eq('id', id)
  if (error) throw error
}

export async function cancelAdvance(id: string): Promise<void> {
  if (isDemo) {
    saveTable('adv_advances', loadTable<Advance>('adv_advances', () => []).map((x) => (x.id === id ? { ...x, status: 'cancelled' as const } : x)))
    return
  }
  const { error } = await sb().from('adv_advances').update({ status: 'cancelled' }).eq('id', id)
  if (error) throw error
}

export async function addItem(i: NewItem): Promise<void> {
  if (isDemo) {
    saveTable('adv_items', [...loadTable<AdvItem>('adv_items', () => []), { ...i, id: uid() }])
    return
  }
  const { error } = await sb().from('adv_items').insert(i)
  if (error) throw error
}

export async function deleteItem(id: string): Promise<void> {
  if (isDemo) {
    saveTable('adv_items', loadTable<AdvItem>('adv_items', () => []).filter((x) => x.id !== id))
    return
  }
  const { error } = await sb().from('adv_items').delete().eq('id', id)
  if (error) throw error
}
