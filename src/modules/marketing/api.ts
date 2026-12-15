import { addDays, today } from '../../core/format'
import { loadTable, rng, saveTable, uid } from '../../core/demo'
import { isDemo, sb } from '../../core/supabase'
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
