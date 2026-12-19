/**
 * Tải dữ liệu Inventory đã đồng bộ (bảng inv_*) dùng chung cho các trang Kho & hàng hoá.
 */
import { isDemo, sb } from '../../core/supabase'
import type { CostRow, PurchaseLine, Recipe } from './invLogic'

export interface SyncRun { ran_at: string; cost_run_at: string | null }

export async function selectAll<T>(table: string, cols: string, filter: (q: any) => any = (q) => q): Promise<T[]> {
  if (isDemo) return []
  const out: T[] = []
  for (let page = 0; ; page++) {
    const { data, error } = await filter(sb().from(table).select(cols)).range(page * 1000, page * 1000 + 999)
    if (error) throw error
    out.push(...((data ?? []) as T[]))
    if ((data?.length ?? 0) < 1000) break
  }
  return out
}

/** Lần đồng bộ gần nhất và tháng giá vốn mới nhất có trên workspace */
export async function lastSync(): Promise<{ run: SyncRun | null; month: string }> {
  if (isDemo) return { run: null, month: '' }
  const { data: runs, error } = await sb().from('inv_sync_runs').select('ran_at,cost_run_at').order('ran_at', { ascending: false }).limit(1)
  // chưa chạy migration 0042 → coi như chưa có dữ liệu, trang hiện lời nhắc thay cho lỗi
  if (error && /schema cache|does not exist/i.test(error.message)) return { run: null, month: '' }
  if (error) throw error
  const { data: ms } = await sb().from('inv_cost_monthly').select('month').order('month', { ascending: false }).limit(1)
  return { run: (runs?.[0] as SyncRun) ?? null, month: (ms?.[0]?.month as string) ?? '' }
}

export const prevMonthOf = (month: string) => {
  const d = new Date(month + 'T00:00:00Z')
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 10)
}

export const loadCosts = (months: string[]) =>
  months.length
    ? selectAll<CostRow & { opening_value?: number | null; receipt_value?: number | null }>(
        'inv_cost_monthly', 'month,warehouse_id,item_id,item_name,unit,avg_price,source,computed_at,opening_value,receipt_value', (q) => q.in('month', months))
    : Promise.resolve([])

export const loadPurchases = (fromIso: string) =>
  selectAll<PurchaseLine>('inv_purchase_lines', 'line_key,gr_id,gr_date,warehouse_id,supplier_name,item_id,item_name,main_unit,main_qty,main_price,amount', (q) => q.gte('gr_date', fromIso))

export const loadRecipes = () => selectAll<Recipe>('inv_recipes', '*')

export const dt = (s: string | null | undefined) => (s ? new Date(s).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—')
export const DAY = 86400e3
