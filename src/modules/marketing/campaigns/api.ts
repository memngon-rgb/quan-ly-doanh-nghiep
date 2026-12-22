import { loadTable, saveTable, uid } from '../../../core/demo'
import { isDemo, sb } from '../../../core/supabase'
import { all, listLaunches, loadDailyData } from '../daily/api'
import type { ItemDay, Launch } from '../daily/types'
import type { Campaign, CampaignDay } from './calc'

/** Dùng khi CHƯA chạy 0053 (chưa có bảng mkt_campaigns), để trang có số ngay. Có bảng rồi thì chỉ đọc bảng. */
const SEED: Campaign[] = [{
  id: 'seed-shopee-1912', name: 'Live ShopeeFood: giảm 50% Xôi no nê', channel: 'shopeefood',
  start_date: '2026-12-19', end_date: '2026-12-25', item_codes: ['XO13'],
  note: 'Bán voucher trên live thứ 7 19/12, dùng trong 7 ngày (19–25/12).',
}]
const SEED_LAUNCH: Launch = {
  id: 'seed-xa-xiu', name: 'Xôi xá xíu', item_codes: [], launch_date: '2026-12-20',
  target_qty_per_day: null, target_revenue_per_day: null, note: 'Mở bán 20/12.', is_active: true, created_at: '2026-12-20T00:00:00Z',
}
const withSeed = (ls: Launch[]) => (ls.some((l) => /xá xíu/i.test(l.name)) ? ls : [SEED_LAUNCH, ...ls])

export interface Plans { campaigns: Campaign[]; launches: Launch[]; /** false = chưa chạy 0053, chưa thêm/sửa được */ hasTable: boolean }

export async function loadPlans(): Promise<Plans> {
  if (isDemo) return { campaigns: loadTable<Campaign>('mkt_campaigns', () => SEED), launches: withSeed(await listLaunches()), hasTable: true }
  const [{ data, error }, launches] = await Promise.all([
    sb().from('mkt_campaigns').select('id,name,channel,start_date,end_date,item_codes,note').order('start_date', { ascending: false }),
    listLaunches(),
  ])
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') return { campaigns: SEED, launches: withSeed(launches), hasTable: false }
    throw error
  }
  return { campaigns: data as Campaign[], launches, hasTable: true }
}

export async function saveCampaign(c: Omit<Campaign, 'id'> & { id?: string }): Promise<void> {
  if (isDemo) {
    const rows = loadTable<Campaign>('mkt_campaigns', () => SEED)
    saveTable('mkt_campaigns', c.id ? rows.map((x) => (x.id === c.id ? { ...x, ...c, id: x.id } : x)) : [{ ...c, id: uid() }, ...rows])
    return
  }
  const { id, ...rest } = c
  const { error } = id ? await sb().from('mkt_campaigns').update(rest).eq('id', id) : await sb().from('mkt_campaigns').insert(rest)
  if (error) throw error
}

export async function deleteCampaign(id: string): Promise<void> {
  if (isDemo) { saveTable('mkt_campaigns', loadTable<Campaign>('mkt_campaigns', () => SEED).filter((x) => x.id !== id)); return }
  const { error } = await sb().from('mkt_campaigns').delete().eq('id', id)
  if (error) throw error
}

export async function loadSales(from: string, to: string): Promise<{ channels: CampaignDay[]; items: ItemDay[] }> {
  if (isDemo) {
    const d = await loadDailyData(from, to, '')
    return { channels: d.channels.map((r) => ({ ...r, discount: Math.round(r.gross * 0.08), commission: Math.max(0, Math.round(r.gross * 0.92) - r.net) })), items: d.items }
  }
  const [channels, items] = await Promise.all([
    all<CampaignDay>('fin_daily_channels', 'branch_id,sale_date,channel,orders,net,gross,discount,commission', from, to, '', ['sale_date', 'branch_id', 'channel']),
    all<ItemDay>('fin_item_sales', 'branch_id,sale_date,source,item_code,item_name,qty,revenue', from, to, '', ['sale_date', 'branch_id', 'source', 'item_code']),
  ])
  return { channels, items }
}
