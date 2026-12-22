import { addDays, today } from '../../../core/format'
import { DEMO_BRANCHES, loadTable, rng, saveTable, uid } from '../../../core/demo'
import { isDemo, sb } from '../../../core/supabase'
import type { ChannelDay, DailyData, HourRow, ItemDay, Launch } from './types'

/** Đọc hết các trang (PostgREST trả tối đa 1000 dòng/lần). */
/** `order` phải là KHOÁ CHÍNH đầy đủ: phân trang theo cột không duy nhất (chỉ sale_date) làm Postgres trả
 *  thứ tự khác nhau giữa các trang → có dòng lặp, có dòng mất (đã gặp thật: 1141 dòng kênh chỉ còn 1139 dòng khác nhau). */
export async function all<T>(table: string, select: string, from: string, to: string, branchId: string, order: string[]): Promise<T[]> {
  const out: T[] = []
  for (let p = 0; ; p++) {
    let q = sb().from(table).select(select).gte('sale_date', from).lte('sale_date', to)
    if (branchId) q = q.eq('branch_id', branchId)
    for (const c of order) q = q.order(c)
    const { data, error } = await q.range(p * 1000, p * 1000 + 999)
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
    return { channels: d.channels.filter(f), items: d.items.filter(f), hours: demoHours(d.channels).filter(f) }
  }
  const [channels, items, hours] = await Promise.all([
    all<ChannelDay>('fin_daily_channels', 'branch_id,sale_date,channel,orders,net,gross', from, to, branchId, ['sale_date', 'branch_id', 'channel']),
    all<ItemDay>('fin_item_sales', 'branch_id,sale_date,source,item_code,item_name,qty,revenue', from, to, branchId, ['sale_date', 'branch_id', 'source', 'item_code']),
    loadHours(from, to, branchId),
  ])
  return { channels, items, hours }
}

/** Doanh thu theo giờ (fin_hourly_sales). Bảng chưa tạo (chưa chạy 0050) → trả rỗng để trang vẫn chạy. */
export async function loadHours(from: string, to: string, branchId: string): Promise<HourRow[]> {
  if (isDemo) {
    return demoHours(demoData().channels).filter((r) => r.sale_date >= from && r.sale_date <= to && (!branchId || r.branch_id === branchId))
  }
  const out: HourRow[] = []
  for (let p = 0; ; p++) {
    let q = sb().from('fin_hourly_sales').select('branch_id,sale_date,hour,channel,orders,net').gte('sale_date', from).lte('sale_date', to)
    if (branchId) q = q.eq('branch_id', branchId)
    const { data, error } = await q.order('sale_date').order('branch_id').order('hour').order('channel').range(p * 1000, p * 1000 + 999)
    if (error) {
      const e = error as { code?: string; message?: string }
      if (e.code === 'PGRST205' || e.code === '42P01' || /fin_hourly_sales/.test(e.message ?? '')) return []
      throw error
    }
    out.push(...(data as HourRow[]))
    if ((data?.length ?? 0) < 1000) return out
  }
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
  const { data, error } = await sb().from('mkt_product_launches').select('id,name,item_codes,launch_date,target_qty_per_day,target_revenue_per_day,note,is_active,created_at').order('created_at', { ascending: false })
  if (error) throw error
  return data as Launch[]
}
export async function saveLaunch(l: Omit<Launch, 'id'> & { id?: string }): Promise<void> {
  if (isDemo) {
    const rows = loadTable<Launch>('mkt_product_launches', demoLaunches)
    saveTable('mkt_product_launches', l.id ? rows.map((x) => (x.id === l.id ? { ...x, ...l, id: x.id } : x)) : [{ ...l, id: uid(), created_at: new Date().toISOString() }, ...rows])
    return
  }
  const { id, created_at: _created, ...rest } = l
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
/** Chia doanh thu từng kênh/ngày minh họa ra giờ 6–21: đỉnh sáng 6–9h và đỉnh trưa 11–13h (kiểu tiệm xôi). */
const DEMO_HOUR_W: Record<number, number> = {
  6: 9, 7: 13, 8: 11, 9: 7, 10: 5, 11: 9, 12: 11, 13: 7, 14: 3, 15: 3, 16: 4, 17: 5, 18: 5, 19: 4, 20: 2, 21: 2,
}
function demoHours(channels: ChannelDay[]): HourRow[] {
  const r = rng(4242) // seed riêng, không đụng số kênh/món minh họa
  const out: HourRow[] = []
  for (const c of channels) {
    if (c.channel === 'B2B') { out.push({ branch_id: c.branch_id, sale_date: c.sale_date, hour: 9, channel: c.channel, orders: c.orders, net: c.net }); continue }
    // giao hàng (Grab, Shopee…) dồn về trưa nhiều hơn, tại chỗ/mang về dồn về sáng
    const delivery = !/TẠI CHỖ|MANG VỀ/.test(c.channel)
    const ws = Object.entries(DEMO_HOUR_W).map(([h, w]) => {
      const hh = Number(h)
      const tilt = delivery ? (hh >= 10 && hh <= 13 ? 1.5 : hh <= 9 ? 0.6 : 1) : 1
      return { hour: hh, w: w * tilt * (0.75 + r() * 0.5) }
    })
    const tw = ws.reduce((s, x) => s + x.w, 0)
    let netLeft = c.net; let ordLeft = c.orders
    let peak = ws[0]
    for (const x of ws) if (x.w > peak.w) peak = x
    const rows = ws.map((x) => {
      const net = Math.round(c.net * (x.w / tw)); const orders = Math.round(c.orders * (x.w / tw))
      netLeft -= net; ordLeft -= orders
      return { branch_id: c.branch_id, sale_date: c.sale_date, hour: x.hour, channel: c.channel, orders, net }
    })
    const pk = rows.find((x) => x.hour === peak.hour)!
    pk.net += netLeft; pk.orders = Math.max(0, pk.orders + ordLeft)
    for (const x of rows) if (x.net > 0 || x.orders > 0) out.push(x)
  }
  return out
}
function demoLaunches(): Launch[] {
  return [{ id: 'demo-l1', name: 'Xôi mặn đặc biệt (minh họa)', item_codes: ['NEW01'], launch_date: addDays(today(), -21), target_qty_per_day: 30, note: '', is_active: true }]
}
