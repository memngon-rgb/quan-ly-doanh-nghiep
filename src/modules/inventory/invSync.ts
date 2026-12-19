/**
 * Đẩy dữ liệu iPOS Inventory (do tools/ivt-sync/pull.js lưu ở mau-bao-cao/ivt-sync/) lên Supabase.
 * Chạy trong tab dev localhost:5173 ĐÃ ĐĂNG NHẬP (dùng phiên của chủ, không cần khoá bí mật):
 *   const m = await import('/src/modules/finance/invSync.ts'); await m.pushAll()
 * Ghi đè theo tháng: dòng phiếu nhập / giá vốn của tháng có trong tệp mà không còn trên Inventory sẽ bị xoá;
 * công thức không còn trong danh sách được đánh dấu ngưng (không xoá).
 */
import { sb } from '../../core/supabase'
import { priceChanges, summaryText, type PurchaseLine, type Recipe } from './invLogic'

type Row = Record<string, unknown>

async function file<T>(name: string): Promise<T> {
  const r = await fetch(`/mau-bao-cao/ivt-sync/${name}?t=${Date.now()}`, { cache: 'no-store' })
  if (!r.ok) throw new Error(`Không đọc được ${name}`)
  return (await r.json()) as T
}

async function selectAll<T>(table: string, cols: string, filter: (q: any) => any): Promise<T[]> {
  const out: T[] = []
  for (let page = 0; ; page++) {
    const { data, error } = await filter(sb().from(table).select(cols)).range(page * 1000, page * 1000 + 999)
    if (error) throw error
    out.push(...((data ?? []) as T[]))
    if ((data?.length ?? 0) < 1000) break
  }
  return out
}

async function upsert(table: string, rows: Row[], onConflict: string) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await sb().from(table).upsert(rows.slice(i, i + 500), { onConflict })
    if (error) throw new Error(`${table}: ${error.message}`)
  }
}

const monthEnd = (m: string) => {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(mo === 12 ? y + 1 : y, mo === 12 ? 0 : mo, 1) - 7 * 3600e3).toISOString()
}
const monthStart = (m: string) => {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, 1) - 7 * 3600e3).toISOString()
}

async function pushPurchases(name: string) {
  const f = await file<{ month: string; rows: Row[] }>(name)
  const now = new Date().toISOString()
  await upsert('inv_purchase_lines', f.rows.map((r) => ({ ...r, synced_at: now })), 'line_key')
  const keep = new Set(f.rows.map((r) => r.line_key as string))
  const old = await selectAll<{ line_key: string }>('inv_purchase_lines', 'line_key', (q) => q.gte('gr_date', monthStart(f.month)).lt('gr_date', monthEnd(f.month)))
  const stale = old.map((o) => o.line_key).filter((k) => !keep.has(k))
  for (let i = 0; i < stale.length; i += 100) {
    const { error } = await sb().from('inv_purchase_lines').delete().in('line_key', stale.slice(i, i + 100))
    if (error) throw error
  }
  return { month: f.month, rows: f.rows.length, removed: stale.length }
}

let classCache: Map<string, string> | null = null
async function itemClasses(): Promise<Map<string, string>> {
  if (classCache) return classCache
  classCache = new Map()
  try {
    const f = await file<{ rows: { item_id: string; item_class: string | null }[] }>('items.json')
    for (const r of f.rows) if (r.item_class) classCache.set(r.item_id, r.item_class)
  } catch { /* chưa quét danh mục hàng hoá */ }
  return classCache
}

async function pushCost(name: string) {
  const f = await file<{ month: string; computed_at: string | null; rows: Row[] }>(name)
  const now = new Date().toISOString()
  // giữ dòng cuối nếu Inventory trả trùng (kho, mã)
  // loại hàng lấy từ danh mục hàng hoá (items.json) nếu có
  const cls = await itemClasses()
  const uniq = new Map<string, Row>()
  for (const r of f.rows) uniq.set(`${r.warehouse_id}|${r.item_id}`, { ...r, item_class: cls.get(r.item_id as string) ?? r.item_class ?? null, month: f.month, synced_at: now })
  try {
    await upsert('inv_cost_monthly', [...uniq.values()], 'month,warehouse_id,item_id')
  } catch (e) {
    // chưa chạy 0048 (chưa có cột item_class): đẩy không kèm loại hàng
    if (!/item_class/.test(String((e as Error).message))) throw e
    await upsert('inv_cost_monthly', [...uniq.values()].map(({ item_class: _c, ...r }) => r), 'month,warehouse_id,item_id')
  }
  const old = await selectAll<{ warehouse_id: string; item_id: string }>('inv_cost_monthly', 'warehouse_id,item_id', (q) => q.eq('month', f.month))
  const stale = old.filter((o) => !uniq.has(`${o.warehouse_id}|${o.item_id}`))
  for (const s of stale) {
    const { error } = await sb().from('inv_cost_monthly').delete().eq('month', f.month).eq('warehouse_id', s.warehouse_id).eq('item_id', s.item_id)
    if (error) throw error
  }
  return { month: f.month, rows: uniq.size, removed: stale.length, computed_at: f.computed_at }
}

async function pushRecipes() {
  const f = await file<{ rows: Row[] }>('recipes.json')
  const before = await selectAll<{ recipe_id: string; active: boolean }>('inv_recipes', 'recipe_id,active', (q) => q)
  const known = new Set(before.map((b) => b.recipe_id))
  const now = new Date().toISOString()
  await upsert('inv_recipes', f.rows.map((r) => ({ ...r, synced_at: now })), 'recipe_id')
  const keep = new Set(f.rows.map((r) => r.recipe_id as string))
  const gone = before.filter((b) => b.active && !keep.has(b.recipe_id)).map((b) => b.recipe_id)
  for (let i = 0; i < gone.length; i += 100) {
    const { error } = await sb().from('inv_recipes').update({ active: false, synced_at: now }).in('recipe_id', gone.slice(i, i + 100))
    if (error) throw error
  }
  const added = f.rows.filter((r) => !known.has(r.recipe_id as string))
  return { rows: f.rows.length, added: before.length ? added.map((r) => `${r.item_name}${r.channel ? ' (' + r.channel + ')' : ''}`) : [], firstLoad: !before.length, deactivated: gone.length }
}

export async function pushAll(opts: { alertDays?: number } = {}) {
  const { data: u } = await sb().auth.getUser()
  if (!u.user) throw new Error('Tab dev chưa đăng nhập workspace')
  classCache = null
  const list = (await (await fetch('/__ivt-sync/list', { cache: 'no-store' })).json()) as string[]
  const manifest = list.includes('manifest.json') ? await file<{ ran_at: string; cost_run_at: string | null }>('manifest.json') : null
  const purchases = []
  for (const n of list.filter((n) => n.startsWith('purchases_'))) purchases.push(await pushPurchases(n))
  const costs = []
  for (const n of list.filter((n) => n.startsWith('cost_'))) costs.push(await pushCost(n))
  const recipes = list.includes('recipes.json') ? await pushRecipes() : null

  const counts = { purchases, costs, recipes: recipes && { rows: recipes.rows, added: recipes.added.length, deactivated: recipes.deactivated } }
  const { error } = await sb().from('inv_sync_runs').insert({ cost_run_at: manifest?.cost_run_at ?? costs.map((c) => c.computed_at).filter(Boolean).sort().pop() ?? null, counts })
  if (error) throw error

  // Cảnh báo giá nhập tăng: đợt nhập trong N ngày gần đây tăng ≥5% so với đợt trước
  const since = new Date(Date.now() - (opts.alertDays ?? 7) * 86400e3).toISOString()
  const from = new Date(Date.now() - 400 * 86400e3).toISOString()
  const lines = await selectAll<PurchaseLine>('inv_purchase_lines', 'line_key,gr_id,gr_date,warehouse_id,supplier_name,item_id,item_name,item_class,main_unit,main_qty,main_price,amount', (q) => q.gte('gr_date', from))
  const recs = await selectAll<Recipe>('inv_recipes', '*', (q) => q.eq('active', true))
  return { counts, newRecipes: recipes?.added ?? [], alerts: summaryText(priceChanges(lines), recs, since) }
}
