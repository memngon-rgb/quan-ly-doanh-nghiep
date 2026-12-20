/**
 * Tự gắn mã món iPOS cho sản phẩm mới ghi tay (chỉ có tên): tìm món MỚI xuất hiện trên D5
 * (bán lần đầu từ 7 ngày trước ngày ra mắt / ngày tạo trở đi) có tên khớp.
 * Khớp = mọi từ trong tên đã ghi đều có trong tên món iPOS (bỏ dấu, không phân biệt hoa thường),
 * hoặc hai tên trùng ≥ 75% số từ. Một sản phẩm có thể khớp nhiều mã (size nhỏ / lớn).
 */
import { addDays } from '../../../core/format'
import { channelGroup } from './report'
import type { ItemDay, Launch } from './types'

/** 'Xôi Gà Xé (L)' → ['xoi','ga','xe','l'] */
export function nameTokens(s: string): string[] {
  return (s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)
}

/** Điểm khớp tên 0..1 (1 = mọi từ của tên ghi tay đều có trong tên món). */
export function nameScore(launchName: string, itemName: string): number {
  const a = nameTokens(launchName), b = new Set(nameTokens(itemName))
  if (!a.length || !b.size) return 0
  const hit = a.filter((t) => b.has(t)).length
  if (hit === a.length) return 1
  return hit / new Set([...a, ...b]).size
}

export interface ItemInfo { code: string; name: string; firstSeen: string; qty: number; revenue: number }

/** Gom món BÁN LẺ theo mã (bỏ món tiệc/B2B): tên gần nhất, ngày bán đầu tiên trong dữ liệu, tổng SL/doanh thu. */
export function itemCatalog(items: ItemDay[]): Map<string, ItemInfo> {
  const m = new Map<string, ItemInfo & { nameDate: string }>()
  const b2b = new Map<string, boolean>()
  for (const r of items) {
    let isB = b2b.get(r.source)
    if (isB === undefined) { isB = channelGroup(r.source ?? '').isB2B; b2b.set(r.source, isB) }
    if (isB) continue
    let e = m.get(r.item_code)
    if (!e) { e = { code: r.item_code, name: r.item_name ?? '', nameDate: '', firstSeen: r.sale_date, qty: 0, revenue: 0 }; m.set(r.item_code, e) }
    if (r.sale_date < e.firstSeen) e.firstSeen = r.sale_date
    if (r.item_name && r.sale_date >= e.nameDate) { e.name = r.item_name; e.nameDate = r.sale_date }
    e.qty += Number.isFinite(r.qty) ? r.qty : 0
    e.revenue += Number.isFinite(r.revenue) ? r.revenue : 0
  }
  return m
}

export interface LaunchMatch { codes: string[]; names: string[]; firstSeen: string }

/**
 * Mã món khớp cho một sản phẩm mới chưa có mã. `dataFrom` = ngày đầu của dữ liệu đã tải: món bán lần đầu
 * trong 7 ngày đầu dữ liệu không coi là món mới (có thể đã bán từ trước đó).
 */
export function matchLaunch(launch: Pick<Launch, 'name' | 'launch_date' | 'created_at'>, catalog: Map<string, ItemInfo>, dataFrom: string): LaunchMatch | null {
  const anchor = launch.launch_date ?? launch.created_at?.slice(0, 10) ?? null
  const since = anchor ? addDays(anchor, -7) : addDays(dataFrom, 7)
  const newAfter = addDays(dataFrom, 7)
  const hits: (ItemInfo & { score: number })[] = []
  for (const it of catalog.values()) {
    if (it.firstSeen < since || it.firstSeen < newAfter) continue
    const score = nameScore(launch.name, it.name)
    if (score >= 0.75) hits.push({ ...it, score })
  }
  if (!hits.length) return null
  // Có khớp trọn tên thì chỉ lấy các mã khớp trọn
  const best = hits.some((h) => h.score === 1) ? hits.filter((h) => h.score === 1) : hits
  best.sort((a, b) => b.revenue - a.revenue)
  return { codes: best.map((h) => h.code), names: best.map((h) => h.name), firstSeen: best.reduce((m, h) => (h.firstSeen < m ? h.firstSeen : m), best[0].firstSeen) }
}
