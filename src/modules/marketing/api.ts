import { addDays, today } from '../../core/format'
import { loadTable, rng, saveTable, uid } from '../../core/demo'
import { isDemo, sb } from '../../core/supabase'
import type { SocialPost } from './daily/types'
import { daysIn, type ImportRow, type SocialAccount, type SocialStat } from './logic'

/* ---------- Dữ liệu minh họa (chỉ bản xem thử) ---------- */
const DEMO_ACC: SocialAccount[] = [
  { id: 'demo-fb', platform: 'facebook', name: 'Fanpage (minh họa)', url: '', is_active: true, sort: 1 },
  { id: 'demo-ig', platform: 'instagram', name: 'Instagram (minh họa)', url: '', is_active: true, sort: 2 },
  { id: 'demo-tt', platform: 'tiktok', name: 'TikTok (minh họa)', url: '', is_active: true, sort: 3 },
]
function demoStats(): SocialStat[] {
  const r = rng(41)
  const out: SocialStat[] = []
  const base: Record<string, number> = { 'demo-fb': 18000, 'demo-ig': 5200, 'demo-tt': 9000 }
  // Số liệu theo tuần, 26 tuần gần nhất
  let end = addDays(today(), -((new Date().getDay() + 6) % 7) - 1)
  const weeks: string[] = []
  for (let i = 0; i < 26; i++) { weeks.unshift(end); end = addDays(end, -7) }
  for (const a of DEMO_ACC) {
    let f = base[a.id]
    for (const to of weeks) {
      const reach = Math.round(f * (0.6 + r() * 1.4))
      f += Math.round(f * (0.002 + r() * 0.01))
      out.push({
        id: uid(), account_id: a.id, period_from: addDays(to, -6), period_to: to, followers: f,
        posts: Math.round(2 + r() * 5), reach, views: Math.round(reach * (1.3 + r())), engagements: Math.round(reach * (0.02 + r() * 0.05)),
        clicks: Math.round(reach * r() * 0.01), messages: a.platform === 'tiktok' ? null : Math.round(r() * 30), note: '', source: 'manual',
      })
    }
  }
  return out
}
const accDemo = () => loadTable<SocialAccount>('mkt_social_accounts', () => DEMO_ACC)
const statDemo = () => loadTable<SocialStat>('mkt_social_stats', demoStats)

/* ---------- Kênh ---------- */
export async function listAccounts(): Promise<SocialAccount[]> {
  if (isDemo) return [...accDemo()].sort((a, b) => a.sort - b.sort)
  const { data, error } = await sb().from('mkt_social_accounts').select('*').order('sort').order('created_at')
  if (error) throw error
  return data as SocialAccount[]
}
export async function saveAccount(a: Omit<SocialAccount, 'id'> & { id?: string }): Promise<void> {
  if (isDemo) {
    const rows = accDemo()
    saveTable('mkt_social_accounts', a.id ? rows.map((x) => (x.id === a.id ? { ...x, ...a, id: x.id } : x)) : [...rows, { ...a, id: uid() }])
    return
  }
  const { id, ...rest } = a
  const { error } = id ? await sb().from('mkt_social_accounts').update(rest).eq('id', id) : await sb().from('mkt_social_accounts').insert(rest)
  if (error) throw error
}
export async function deleteAccount(id: string): Promise<void> {
  if (isDemo) {
    saveTable('mkt_social_accounts', accDemo().filter((x) => x.id !== id))
    saveTable('mkt_social_stats', statDemo().filter((x) => x.account_id !== id))
    return
  }
  const { error } = await sb().from('mkt_social_accounts').delete().eq('id', id)
  if (error) throw error
}

/* ---------- Số liệu ---------- */
/** Số liệu có ngày cuối kỳ từ `from` trở đi (đủ cho xu hướng 6 tháng + so sánh tháng trước). */
export async function listStats(from: string): Promise<SocialStat[]> {
  if (isDemo) return statDemo().filter((s) => s.period_to >= from)
  const out: SocialStat[] = []
  // Phân trang: PostgREST trả tối đa 1000 dòng mỗi lần
  for (let p = 0; ; p++) {
    const { data, error } = await sb().from('mkt_social_stats').select('*').gte('period_to', from)
      .order('period_to', { ascending: false }).range(p * 1000, p * 1000 + 999)
    if (error) throw error
    out.push(...(data as SocialStat[]))
    if ((data?.length ?? 0) < 1000) break
  }
  return out
}

/** Lưu nhiều kỳ một lúc; trùng (kênh, từ ngày, đến ngày) thì ghi đè. */
export async function upsertStats(rows: (ImportRow & { id?: string })[], source: SocialStat['source']): Promise<void> {
  if (!rows.length) return
  if (rows.some((r) => daysIn(r.period_from, r.period_to) < 1)) throw new Error('Kỳ không hợp lệ.')
  if (isDemo) {
    let all = statDemo()
    for (const r of rows) {
      const same = all.find((x) => x.id === r.id || (x.account_id === r.account_id && x.period_from === r.period_from && x.period_to === r.period_to))
      all = same ? all.map((x) => (x.id === same.id ? { ...x, ...r, id: same.id, source } : x)) : [{ ...r, id: uid(), source }, ...all]
    }
    saveTable('mkt_social_stats', all)
    return
  }
  const now = new Date().toISOString()
  // Sửa một dòng mà đổi kỳ: cập nhật theo id; còn lại upsert theo khóa kỳ
  const byId = rows.filter((r) => r.id)
  for (const { id, ...r } of byId) {
    const { error } = await sb().from('mkt_social_stats').update({ ...r, source, updated_at: now }).eq('id', id!)
    if (error) throw error
  }
  const fresh = rows.filter((r) => !r.id).map(({ id: _id, ...r }) => ({ ...r, source, updated_at: now }))
  for (let i = 0; i < fresh.length; i += 500) {
    const { error } = await sb().from('mkt_social_stats').upsert(fresh.slice(i, i + 500), { onConflict: 'account_id,period_from,period_to' })
    if (error) throw error
  }
}
export async function deleteStat(id: string): Promise<void> {
  if (isDemo) { saveTable('mkt_social_stats', statDemo().filter((x) => x.id !== id)); return }
  const { error } = await sb().from('mkt_social_stats').delete().eq('id', id)
  if (error) throw error
}

/* ---------- Bài đăng (từng bài, nhập từ Metricool / Content Planner) ---------- */
type PostRow = SocialPost & { id: string; source?: 'manual' | 'import' | 'api' }
const POST_NUMS = ['views', 'likes', 'shares', 'saves', 'comments'] as const

/** Bài minh họa ~120 ngày đến hôm nay: 3–8 bài/tuần, lượt xem phân phối đuôi dài (vài bài bùng nổ). */
function demoPosts(): PostRow[] {
  const r = rng(97)
  const plats: [string, string[], number][] = [
    ['Facebook', ['Reel', 'Album', 'Ảnh'], 4200], ['Instagram', ['Reel', 'Album', 'Ảnh'], 2100],
    ['TikTok', ['Video'], 6500], ['Threads', ['Album', 'Bài', 'Ảnh'], 900],
  ]
  const topics = ['Xôi xéo sáng thứ Hai', 'Tào phớ nước cốt dừa mùa thu', 'Gánh xôi đến văn phòng', 'Hậu trường bếp lúc 5 giờ sáng',
    'Combo xôi + sữa đậu', 'Món mới: xôi lá dứa', 'Khách quen kể chuyện', 'Mưa rồi, ăn gì cho ấm', 'Một ngày ở chi nhánh',
    'Cách gói xôi lá chuối', 'Ưu đãi cuối tuần', 'Catering cho công ty']
  const out: PostRow[] = []
  const t = today()
  for (let w = 0; w < 18; w++) {
    const n = 3 + Math.floor(r() * 6)
    for (let i = 0; i < n; i++) {
      const date = addDays(t, -(w * 7 + Math.floor(r() * 7)))
      if (date < addDays(t, -119)) continue
      const [platform, fmts, base] = plats[Math.floor(r() * plats.length)]
      const format = fmts[Math.floor(r() * fmts.length)]
      const boost = format === 'Reel' || format === 'Video' ? 1.6 : 0.6
      const views = Math.round(base * boost * Math.exp((r() - 0.5) * 2.4) * (r() < 0.06 ? 8 + r() * 15 : 1))
      const likes = Math.round(views * (0.008 + r() * 0.03))
      const k = Math.floor(r() * 1e9).toString(36)
      out.push({
        id: uid(), post_date: date, platform, format, url: `https://example.com/${platform.toLowerCase()}/${k}`,
        title: `${topics[Math.floor(r() * topics.length)]} (minh họa)`, views, likes,
        shares: platform === 'Threads' ? null : Math.round(likes * r() * 0.3), saves: platform === 'Facebook' ? null : Math.round(likes * r() * 0.4),
        comments: Math.round(likes * r() * 0.15), source: 'import',
      })
    }
  }
  return out
}
const postDemo = () => loadTable<PostRow>('mkt_social_posts', demoPosts)
const missingTable = (e: { code?: string; message?: string }) =>
  e.code === 'PGRST205' || e.code === '42P01' || /mkt_social_posts/.test(e.message ?? '')

/** Bài đăng trong khoảng ngày [from, to]. Chưa chạy migration 0051 thì trả mảng rỗng. */
export async function listPosts(from: string, to: string): Promise<SocialPost[]> {
  if (isDemo) return postDemo().filter((p) => p.post_date >= from && p.post_date <= to)
  const out: SocialPost[] = []
  for (let p = 0; ; p++) {
    const { data, error } = await sb().from('mkt_social_posts').select('id,post_date,platform,format,url,title,views,likes,shares,saves,comments')
      .gte('post_date', from).lte('post_date', to).order('post_date', { ascending: false }).order('id').range(p * 1000, p * 1000 + 999)
    if (error) { if (missingTable(error)) return []; throw error }
    out.push(...(data as SocialPost[]))
    if ((data?.length ?? 0) < 1000) break
  }
  return out
}

/** Khóa trùng bài: (nền tảng, url); bài chưa có url thì (ngày, nền tảng, định dạng, nội dung). */
export const postKey = (p: SocialPost) => (p.url ? `u|${p.platform}|${p.url}` : `t|${p.post_date}|${p.platform}|${p.format}|${p.title}`)

/** Tìm bài đã lưu trùng với các bài sắp nhập (theo postKey). */
export async function findExistingPosts(rows: SocialPost[]): Promise<Map<string, SocialPost>> {
  const found = new Map<string, SocialPost>()
  if (!rows.length) return found
  if (isDemo) {
    const keys = new Set(rows.map(postKey))
    for (const p of postDemo()) if (keys.has(postKey(p))) found.set(postKey(p), p)
    return found
  }
  const cols = 'id,post_date,platform,format,url,title,views,likes,shares,saves,comments'
  const urls = [...new Set(rows.filter((r) => r.url).map((r) => r.url!))]
  for (let i = 0; i < urls.length; i += 100) {
    const { data, error } = await sb().from('mkt_social_posts').select(cols).in('url', urls.slice(i, i + 100))
    if (error) throw error
    for (const p of data as SocialPost[]) found.set(postKey(p), p)
  }
  const noUrl = rows.filter((r) => !r.url)
  if (noUrl.length) {
    const dates = noUrl.map((r) => r.post_date).sort()
    for (let p = 0; ; p++) {
      const { data, error } = await sb().from('mkt_social_posts').select(cols).is('url', null)
        .gte('post_date', dates[0]).lte('post_date', dates[dates.length - 1]).order('id').range(p * 1000, p * 1000 + 999)
      if (error) throw error
      for (const x of data as SocialPost[]) found.set(postKey(x), x)
      if ((data?.length ?? 0) < 1000) break
    }
  }
  return found
}

/** Số mới của bài đã có: ô trống trong file thì giữ số cũ. null nếu không có gì đổi. */
export function mergePostNumbers(old: SocialPost, row: SocialPost): Partial<SocialPost> | null {
  const patch: Partial<SocialPost> = {}
  for (const k of POST_NUMS) if (row[k] != null && row[k] !== old[k]) patch[k] = row[k]
  return Object.keys(patch).length ? patch : null
}

/** Nhập nhiều bài: trùng bài thì cập nhật số, còn lại thêm mới. */
export async function upsertPosts(rows: SocialPost[]): Promise<{ inserted: number; updated: number }> {
  const uniq = new Map<string, SocialPost>()
  for (const r of rows) uniq.set(postKey(r), r)
  const existing = await findExistingPosts([...uniq.values()])
  const fresh: SocialPost[] = []
  const changes: { id: string; patch: Partial<SocialPost> }[] = []
  for (const [k, r] of uniq) {
    const old = existing.get(k)
    if (!old) { fresh.push(r); continue }
    const patch = mergePostNumbers(old, r)
    if (patch) changes.push({ id: old.id!, patch })
  }
  if (isDemo) {
    const byId = new Map(changes.map((c) => [c.id, c.patch]))
    const all = postDemo().map((p) => (byId.has(p.id) ? { ...p, ...byId.get(p.id) } : p))
    saveTable('mkt_social_posts', [...fresh.map((r) => ({ ...r, id: uid(), source: 'import' as const })), ...all])
    return { inserted: fresh.length, updated: changes.length }
  }
  const now = new Date().toISOString()
  const strip = ({ id: _id, ...r }: SocialPost) => ({ ...r, source: 'import', updated_at: now })
  for (let i = 0; i < fresh.length; i += 500) {
    const { error } = await sb().from('mkt_social_posts').insert(fresh.slice(i, i + 500).map(strip))
    if (error) throw error
  }
  // Cập nhật từng bài (chỉ các bài thật sự đổi số), chạy song song 10 bài một lượt
  for (let i = 0; i < changes.length; i += 10) {
    const res = await Promise.all(changes.slice(i, i + 10).map((c) => sb().from('mkt_social_posts').update({ ...c.patch, updated_at: now }).eq('id', c.id)))
    const bad = res.find((x) => x.error)
    if (bad?.error) throw bad.error
  }
  return { inserted: fresh.length, updated: changes.length }
}

export async function deletePost(id: string): Promise<void> {
  if (isDemo) { saveTable('mkt_social_posts', postDemo().filter((x) => x.id !== id)); return }
  const { error } = await sb().from('mkt_social_posts').delete().eq('id', id)
  if (error) throw error
}
