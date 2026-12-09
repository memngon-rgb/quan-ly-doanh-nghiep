import { isDemo, sb } from '../../core/supabase'
import { loadTable, saveTable, uid } from '../../core/demo'
import type { ArInvoice, ArPayment, NewInvoice, NewPayment } from './logic'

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

export const listInvoices = (): Promise<ArInvoice[]> =>
  isDemo ? Promise.resolve(loadTable<ArInvoice>('ar_invoices', () => [])) : all<ArInvoice>('ar_invoices', 'order_date')
export const listPayments = (): Promise<ArPayment[]> =>
  isDemo ? Promise.resolve(loadTable<ArPayment>('ar_payments', () => [])) : all<ArPayment>('ar_payments', 'paid_date')

export async function addInvoice(inv: NewInvoice, first?: Omit<NewPayment, 'invoice_id'>): Promise<void> {
  if (isDemo) {
    const id = uid()
    saveTable('ar_invoices', [...loadTable<ArInvoice>('ar_invoices', () => []), { ...inv, id, status: 'open' as const }])
    if (first) saveTable('ar_payments', [...loadTable<ArPayment>('ar_payments', () => []), { ...first, id: uid(), invoice_id: id }])
    return
  }
  const { data, error } = await sb().from('ar_invoices').insert(inv).select('id').single()
  if (error) throw error
  if (first) await addPayment({ ...first, invoice_id: (data as { id: string }).id })
}

export async function cancelInvoice(id: string): Promise<void> {
  if (isDemo) {
    saveTable('ar_invoices', loadTable<ArInvoice>('ar_invoices', () => []).map((i) => (i.id === id ? { ...i, status: 'cancelled' as const } : i)))
    return
  }
  const { error } = await sb().from('ar_invoices').update({ status: 'cancelled' }).eq('id', id)
  if (error) throw error
}

export async function addPayment(p: NewPayment): Promise<void> {
  if (isDemo) {
    saveTable('ar_payments', [...loadTable<ArPayment>('ar_payments', () => []), { ...p, id: uid() }])
    return
  }
  const { error } = await sb().from('ar_payments').insert(p)
  if (error) throw error
}

export async function deletePayment(id: string): Promise<void> {
  if (isDemo) {
    saveTable('ar_payments', loadTable<ArPayment>('ar_payments', () => []).filter((p) => p.id !== id))
    return
  }
  const { error } = await sb().from('ar_payments').delete().eq('id', id)
  if (error) throw error
}

export async function updateInvoice(id: string, patch: Partial<Pick<ArInvoice, 'customer_name' | 'customer_phone' | 'order_no' | 'due_date' | 'note'>>): Promise<void> {
  if (isDemo) {
    saveTable('ar_invoices', loadTable<ArInvoice>('ar_invoices', () => []).map((i) => (i.id === id ? { ...i, ...patch } : i)))
    return
  }
  const { error } = await sb().from('ar_invoices').update(patch).eq('id', id)
  if (error) throw error
}
