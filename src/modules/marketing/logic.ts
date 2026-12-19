import { addDays, monthRange, shiftMonth } from '../../core/format'

export type Platform = 'facebook' | 'instagram' | 'tiktok' | 'youtube' | 'zalo' | 'threads' | 'other'

export const PLATFORMS: { key: Platform; label: string; color: string }[] = [
  { key: 'facebook', label: 'Facebook', color: '#3b6fd6' },
  { key: 'instagram', label: 'Instagram', color: '#c2507f' },
  { key: 'tiktok', label: 'TikTok', color: '#2b2f33' },
  { key: 'youtube', label: 'YouTube', color: '#d0473b' },
  { key: 'zalo', label: 'Zalo OA', color: '#2f8ad8' },
  { key: 'threads', label: 'Threads', color: '#6b6f73' },
  { key: 'other', label: 'Khác', color: '#8a9a90' },
]
export const platformOf = (k: string) => PLATFORMS.find((p) => p.key === k) ?? PLATFORMS[PLATFORMS.length - 1]

export interface SocialAccount { id: string; platform: Platform; name: string; url: string; is_active: boolean; sort: number }

/** Các chỉ số dạng "dòng chảy" (cộng dồn được qua các kỳ). Người theo dõi là số tồn, xử lý riêng. */
export const FLOW_METRICS = [
  { key: 'posts', label: 'Bài đăng', hint: 'Số bài, video đăng trong kỳ' },
  { key: 'reach', label: 'Tiếp cận', hint: 'Số người nhìn thấy nội dung' },
  { key: 'views', label: 'Lượt xem', hint: 'Lượt hiển thị hoặc lượt xem video' },
  { key: 'engagements', label: 'Tương tác', hint: 'Cảm xúc + bình luận + chia sẻ + lưu' },
  { key: 'clicks', label: 'Lượt nhấp', hint: 'Nhấp vào liên kết, nút gọi, chỉ đường' },
  { key: 'messages', label: 'Tin nhắn', hint: 'Tin nhắn mới từ khách' },
] as const
export type FlowKey = (typeof FLOW_METRICS)[number]['key']

export interface SocialStat {
  id: string; account_id: string; period_from: string; period_to: string
  followers: number | null
  posts: number | null; reach: number | null; views: number | null; engagements: number | null; clicks: number | null; messages: number | null
  note: string; source: 'manual' | 'import' | 'api'
}

export const daysIn = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1

/** Hai kỳ của cùng một kênh có chồng ngày lên nhau không (chồng thì cộng số sẽ bị tính hai lần). */
export const overlaps = (a: { period_from: string; period_to: string }, b: { period_from: string; period_to: string }) =>
  a.period_from <= b.period_to && b.period_from <= a.period_to

/** Một kỳ được tính vào tháng chứa ngày cuối kỳ (kỳ tuần vắt qua hai tháng thì tính cho tháng sau). */
const inMonth = (s: SocialStat, ym: string) => s.period_to.slice(0, 7) === ym

/** Số người theo dõi gần nhất tính đến hết ngày `to`. */
function followersAt(rows: SocialStat[], to: string): number | null {
  let best: SocialStat | null = null
  for (const r of rows) if (r.followers != null && r.period_to <= to && (!best || r.period_to > best.period_to)) best = r
  return best?.followers ?? null
}

export type Flows = Record<FlowKey, number | null>
const emptyFlows = (): Flows => ({ posts: null, reach: null, views: null, engagements: null, clicks: null, messages: null })
function addFlows(acc: Flows, r: Partial<Record<FlowKey, number | null>>) {
  for (const m of FLOW_METRICS) { const v = r[m.key]; if (v != null) acc[m.key] = (acc[m.key] ?? 0) + v }
}

export interface MonthStat {
  followers: number | null
  /** Người theo dõi tăng ròng so với cuối tháng trước (null nếu thiếu một trong hai mốc) */
  growth: number | null
  flows: Flows
  /** Số ngày có số liệu của các kỳ tính vào tháng (có thể vượt số ngày của tháng nếu kỳ vắt qua tháng trước) */
  coveredDays: number
  monthDays: number
}

/** Tổng hợp một tháng cho một tập dòng số liệu (một kênh hoặc nhiều kênh đã gộp thì gọi cho từng kênh rồi cộng). */
export function monthStat(rows: SocialStat[], ym: string): MonthStat {
  const { to, from, days } = monthRange(ym)
  const flows = emptyFlows()
  const covered = new Set<string>()
  for (const r of rows) {
    if (!inMonth(r, ym)) continue
    addFlows(flows, r)
    // Đếm cả ngày của kỳ vắt từ tháng trước: số trong kỳ được tính trọn cho tháng này, nên chia trung bình/ngày phải chia đủ
    for (let d = r.period_from; d <= r.period_to; d = addDays(d, 1)) covered.add(d)
  }
  const followers = followersAt(rows, to)
  const prev = followersAt(rows, addDays(from, -1))
  return { followers, growth: followers != null && prev != null ? followers - prev : null, flows, coveredDays: covered.size, monthDays: days }
}

export interface AccountMonth { account: SocialAccount; cur: MonthStat; prev: MonthStat }

/** Bảng tháng: từng kênh (tháng này và tháng trước) + dòng tổng. */
export function monthTable(accounts: SocialAccount[], stats: SocialStat[], ym: string) {
  const by = new Map<string, SocialStat[]>()
  for (const s of stats) by.set(s.account_id, [...(by.get(s.account_id) ?? []), s])
  const pm = shiftMonth(ym, -1)
  const rows: AccountMonth[] = accounts.map((a) => ({ account: a, cur: monthStat(by.get(a.id) ?? [], ym), prev: monthStat(by.get(a.id) ?? [], pm) }))
  return { rows, total: { cur: sumStats(rows.map((r) => r.cur)), prev: sumStats(rows.map((r) => r.prev)) } }
}

export function sumStats(list: MonthStat[]): MonthStat {
  const flows = emptyFlows()
  let followers: number | null = null
  let growth: number | null = null
  for (const s of list) {
    addFlows(flows, s.flows)
    if (s.followers != null) followers = (followers ?? 0) + s.followers
    if (s.growth != null) growth = (growth ?? 0) + s.growth
  }
  const withData = list.filter((s) => s.coveredDays > 0)
  return {
    followers, growth, flows,
    coveredDays: withData.length ? Math.min(...withData.map((s) => s.coveredDays)) : 0,
    monthDays: list[0]?.monthDays ?? 0,
  }
}

/** Tỉ lệ tương tác = tương tác / tiếp cận (không có tiếp cận thì chia cho lượt xem). */
export function engagementRate(f: Flows): number | null {
  if (f.engagements == null) return null
  const base = f.reach || f.views
  return base ? f.engagements / base : null
}

/** % thay đổi; null nếu không so được. */
export const change = (cur: number | null, prev: number | null) => (cur == null || prev == null || prev === 0 ? null : (cur - prev) / prev)

/** Xu hướng n tháng gần nhất (cũ → mới) cho tổng các kênh đang chọn. */
export function trend(accounts: SocialAccount[], stats: SocialStat[], ym: string, n = 6) {
  const months = Array.from({ length: n }, (_, i) => shiftMonth(ym, i - n + 1))
  return months.map((m) => ({ month: m, stat: monthTable(accounts, stats, m).total.cur }))
}

/* ---------- Đọc file nhập số liệu ---------- */
export const TEMPLATE_HEADERS = ['Kênh', 'Từ ngày', 'Đến ngày', 'Người theo dõi', ...FLOW_METRICS.map((m) => m.label), 'Ghi chú']

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim()

/** Ô ngày: Date, 'dd/mm/yyyy' hoặc 'yyyy-mm-dd' → 'yyyy-mm-dd' */
export function parseDay(v: unknown): string | null {
  if (v instanceof Date && !isNaN(v.getTime())) return v.toISOString().slice(0, 10)
  const s = String(v ?? '').trim()
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return null
}

/** Ô số: bỏ dấu chấm/phẩy ngăn cách hàng nghìn; ô trống → null */
export function parseNum(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null
  const s = String(v ?? '').trim()
  if (!s) return null
  const n = Number(s.replace(/[.,\s]/g, ''))
  return Number.isFinite(n) ? n : null
}

export type ImportRow = Omit<SocialStat, 'id' | 'source'>

/** Đọc bảng theo mẫu (dòng đầu là tiêu đề). Trả về dòng hợp lệ và danh sách lỗi theo số dòng. */
export function parseImport(table: unknown[][], accounts: SocialAccount[]): { rows: ImportRow[]; errors: string[] } {
  const errors: string[] = []
  const rows: ImportRow[] = []
  if (table.length < 2) return { rows, errors: ['File không có dòng số liệu nào.'] }
  const head = table[0].map((h) => norm(String(h ?? '')))
  const col = (label: string) => head.indexOf(norm(label))
  const idx = TEMPLATE_HEADERS.map(col)
  if (idx[0] < 0 || idx[1] < 0 || idx[2] < 0) return { rows, errors: ['Thiếu cột Kênh, Từ ngày hoặc Đến ngày. Hãy dùng file mẫu.'] }
  const byName = new Map(accounts.map((a) => [norm(a.name), a]))
  table.slice(1).forEach((r, i) => {
    const line = i + 2
    const get = (k: number) => (idx[k] >= 0 ? r[idx[k]] : null)
    const name = String(get(0) ?? '').trim()
    if (!name && r.every((c) => c == null || String(c).trim() === '')) return
    const acc = byName.get(norm(name))
    if (!acc) return errors.push(`Dòng ${line}: không có kênh tên “${name}”. Thêm kênh ở tab Kênh trước.`)
    const from = parseDay(get(1)); const to = parseDay(get(2))
    if (!from || !to) return errors.push(`Dòng ${line}: ngày không đọc được (dùng dd/mm/yyyy).`)
    if (from > to) return errors.push(`Dòng ${line}: Từ ngày sau Đến ngày.`)
    const row: ImportRow = { account_id: acc.id, period_from: from, period_to: to, followers: parseNum(get(3)), posts: null, reach: null, views: null, engagements: null, clicks: null, messages: null, note: String(get(4 + FLOW_METRICS.length) ?? '').trim() }
    FLOW_METRICS.forEach((m, k) => { row[m.key] = parseNum(get(4 + k)) })
    if (row.followers == null && FLOW_METRICS.every((m) => row[m.key] == null)) return errors.push(`Dòng ${line}: chưa có chỉ số nào.`)
    rows.push(row)
  })
  // Các dòng trong cùng file chồng ngày nhau
  rows.forEach((a, i) => rows.slice(i + 1).forEach((b) => {
    if (a.account_id === b.account_id && overlaps(a, b) && !(a.period_from === b.period_from && a.period_to === b.period_to)) {
      errors.push(`Kênh ${accounts.find((x) => x.id === a.account_id)?.name}: kỳ ${a.period_from}→${a.period_to} chồng với ${b.period_from}→${b.period_to}.`)
    }
  }))
  return { rows, errors }
}
