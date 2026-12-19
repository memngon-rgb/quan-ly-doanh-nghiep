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
  const { data: runs, error } = await sb().from('inv_sync_runs').select('ran_at,cost_run_at').neq('note', 'fabi_sold').order('ran_at', { ascending: false }).limit(1)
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
  selectAll<PurchaseLine>('inv_purchase_lines', 'line_key,gr_id,gr_date,warehouse_id,supplier_name,item_id,item_name,item_class,main_unit,main_qty,main_price,amount', (q) => q.gte('gr_date', fromIso))

/** Mã món có bán trong 6 tháng gần nhất: danh sách quét từ báo cáo B04 Fabi (lưu ở inv_sync_runs, note 'fabi_sold')
 *  cộng mã món trong dữ liệu bán hàng D05 trên workspace từ ngày đó. Trả null khi chưa quét lần nào. */
export async function loadSoldCodes(): Promise<{ codes: Set<string>; from: string; to: string } | null> {
  const { data } = await sb().from('inv_sync_runs').select('ran_at,counts').eq('note', 'fabi_sold').order('ran_at', { ascending: false }).limit(1)
  const run = data?.[0] as { ran_at: string; counts: { from: string; to: string; codes: string[] } } | undefined
  if (!run) return null
  const codes = new Set(run.counts.codes)
  const since = new Date(Date.now() - 183 * DAY).toISOString().slice(0, 10)
  // bán sau lần quét: lấy thêm từ D05 (chỉ đọc mã món, theo trang)
  const rows = await selectAll<{ item_code: string }>('fin_item_sales', 'item_code', (q) => q.gt('sale_date', run.counts.to > since ? run.counts.to : since))
  for (const r of rows) codes.add(r.item_code)
  return { codes, from: run.counts.from, to: run.counts.to }
}

export const loadRecipes = () => selectAll<Recipe>('inv_recipes', '*')

export const dt = (s: string | null | undefined) => (s ? new Date(s).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—')
export const DAY = 86400e3

/** Loại hàng Inventory của từng mặt hàng: danh mục hàng hoá (qua cột item_class của giá vốn, 0048), thiếu thì lấy từ phiếu nhập */
export async function loadItemClasses(month?: string | null): Promise<Map<string, string>> {
  const m = new Map<string, string>()
  // ưu tiên loại hàng trong danh mục hàng hoá (cột item_class của giá vốn), thiếu thì lấy từ phiếu nhập
  try {
    const cs = await selectAll<{ item_id: string; item_class: string | null }>('inv_cost_monthly', 'item_id,item_class', (q) => (month ? q.eq('month', month) : q).not('item_class', 'is', null))
    for (const c of cs) if (c.item_class) m.set(c.item_id, c.item_class)
    if (m.size) return m // đã có loại hàng từ danh mục, khỏi quét phiếu nhập
  } catch { /* chưa có cột item_class */ }
  const lines = await selectAll<{ item_id: string; item_class: string | null }>('inv_purchase_lines', 'item_id,item_class', (q) => q.not('item_class', 'is', null))
  for (const l of lines) if (l.item_class && !m.has(l.item_id)) m.set(l.item_id, l.item_class)
  return m
}
