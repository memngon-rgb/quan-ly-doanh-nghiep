import { addDays, today } from '../../../core/format'
import { DEMO_BRANCHES, loadTable, rng, saveTable, uid } from '../../../core/demo'
import { isDemo, sb } from '../../../core/supabase'
import type { ChannelDay, DailyData, ItemDay, Launch } from './types'

/** Đọc hết các trang (PostgREST trả tối đa 1000 dòng/lần). */
async function all<T>(table: string, select: string, from: string, to: string, branchId: string, order: string): Promise<T[]> {
  const out: T[] = []
  for (let p = 0; ; p++) {
    let q = sb().from(table).select(select).gte('sale_date', from).lte('sale_date', to)
    if (branchId) q = q.eq('branch_id', branchId)
    const { data, error } = await q.order(order).range(p * 1000, p * 1000 + 999)
    if (error) throw error
    out.push(...(data as T[]))
    if ((data?.length ?? 0) < 1000) return out
  }
}

/** Dữ liệu từ `from` đến `to` (cần ≥ 63 ngày trước D để có 8 ngày cùng thứ và nền 4 tuần cho món). */
export async function loadDailyData(from: string, to: string, branchId: string): Promise<DailyData> {
  if (isDemo) {
    const d = demoData()
    const f = <T extends { sale_date: string; branch_id: string }>(r: T) => r.sale_date >= from && r.sale_date <= to && (!branchId || r.branch_id === branchId)
    return { channels: d.channels.filter(f), items: d.items.filter(f) }
  }
  const [channels, items] = await Promise.all([
    all<ChannelDay>('fin_daily_channels', 'branch_id,sale_date,channel,orders,net,gross', from, to, branchId, 'sale_date'),
    all<ItemDay>('fin_item_sales', 'branch_id,sale_date,source,item_code,item_name,qty,revenue', from, to, branchId, 'sale_date'),
  ])
  return { channels, items }
}

/** Ngày gần nhất có doanh thu theo kênh (thường là hôm qua). */
export async function latestSaleDate(): Promise<string | null> {
  if (isDemo) return addDays(today(), -1)
  const { data, error } = await sb().from('fin_daily_channels').select('sale_date').order('sale_date', { ascending: false }).limit(1)
  if (error) throw error
  return (data?.[0]?.sale_date as string | undefined) ?? null
}

/* ---------- Sản phẩm mới ---------- */
export async function listLaunches(): Promise<Launch[]> {
  if (isDemo) return loadTable<Launch>('mkt_product_launches', demoLaunches)
  const { data, error } = await sb().from('mkt_product_launches').select('id,name,item_codes,launch_date,target_qty_per_day,note,is_active').order('launch_date', { ascending: false })
  if (error) throw error
  return data as Launch[]
}
export async function saveLaunch(l: Omit<Launch, 'id'> & { id?: string }): Promise<void> {
  if (isDemo) {
    const rows = loadTable<Launch>('mkt_product_launches', demoLaunches)
    saveTable('mkt_product_launches', l.id ? rows.map((x) => (x.id === l.id ? { ...x, ...l, id: x.id } : x)) : [{ ...l, id: uid() }, ...rows])
    return
  }
  const { id, ...rest } = l
  const { error } = id ? await sb().from('mkt_product_launches').update(rest).eq('id', id) : await sb().from('mkt_product_launches').insert(rest)
  if (error) throw error
}
export async function deleteLaunch(id: string): Promise<void> {
  if (isDemo) { saveTable('mkt_product_launches', loadTable<Launch>('mkt_product_launches', demoLaunches).filter((x) => x.id !== id)); return }
  const { error } = await sb().from('mkt_product_launches').delete().eq('id', id)
  if (error) throw error
}

/* ---------- Dữ liệu minh họa (chỉ bản xem thử, không phải số thật) ---------- */
const DEMO_CH = [
  { channel: 'TẠI CHỖ', share: 0.34, aov: 95000 }, { channel: 'GRAB', share: 0.26, aov: 120000 },
  { channel: 'SHOPEEFOOD NEW', share: 0.18, aov: 110000 }, { channel: 'MANG VỀ', share: 0.14, aov: 70000 },
  { channel: 'BEFOOD NEW', share: 0.05, aov: 105000 }, { channel: 'XANH SM', share: 0.03, aov: 100000 },
]
const DEMO_ITEMS = [
  { code: 'XO13', name: 'Xôi no nê', price: 74000, w: 10 }, { code: 'XO12', name: 'Xôi thịt kho, trứng kho, chả mỡ', price: 57000, w: 8 },
  { code: 'BG04', name: 'Bánh giò thịt nướng', price: 41000, w: 7 }, { code: 'XO04', name: 'Xôi thịt kho', price: 38000, w: 6 },
  { code: 'BG02', name: 'Bánh giò chả mỡ', price: 42000, w: 5 }, { code: 'XO05', name: 'Xôi chà bông, chả mỡ', price: 36000, w: 5 },
  { code: 'TR01', name: 'Trà tắc', price: 20000, w: 4 }, { code: 'XO20', name: 'Xôi gà xé', price: 45000, w: 1.5 },
  { code: 'NEW01', name: 'Xôi mặn đặc biệt (mới)', price: 65000, w: 3 },
]
function demoData(): DailyData {
  const r = rng(77)
  const channels: ChannelDay[] = []; const items: ItemDay[] = []
  const end = addDays(today(), -1)
  const wk = [0.92, 0.9, 0.95, 1, 1.12, 1.25, 1.18] // CN..T7
  for (let i = 120; i >= 0; i--) {
    const d = addDays(end, -i)
    const dow = new Date(`${d}T00:00:00`).getDay()
    for (const b of DEMO_BRANCHES) {
      const base = (b.id === 'demo-b1' ? 22e6 : 13e6) * wk[dow] * (0.85 + r() * 0.3) * (i < 3 ? 0.8 : 1)
      for (const c of DEMO_CH) {
        const net = Math.round(base * c.share * (0.7 + r() * 0.6))
        const orders = Math.max(1, Math.round(net / c.aov))
        channels.push({ branch_id: b.id, sale_date: d, channel: c.channel, orders, net, gross: Math.round(net * 1.2) })
        if (i === 0) continue // món về trễ 1 ngày
        const pool = DEMO_ITEMS.filter((it) => it.code !== 'NEW01' || i <= 20)
        const tw = pool.reduce((s, it) => s + it.w, 0)
        let left = net
        pool.forEach((it, k) => {
          const rev = k === pool.length - 1 ? left : Math.round(net * (it.w / tw) * (0.8 + r() * 0.4))
          left -= rev
          if (rev > 0) items.push({ branch_id: b.id, sale_date: d, source: c.channel, item_code: it.code, item_name: it.name, qty: Math.max(1, Math.round(rev / it.price)), revenue: rev })
        })
      }
    }
  }
  channels.push({ branch_id: 'demo-b1', sale_date: addDays(end, -4), channel: 'B2B', orders: 1, net: 18000000, gross: 18000000 })
  return { channels, items }
}
function demoLaunches(): Launch[] {
  return [{ id: 'demo-l1', name: 'Xôi mặn đặc biệt (minh họa)', item_codes: ['NEW01'], launch_date: addDays(today(), -21), target_qty_per_day: 30, note: '', is_active: true }]
}
