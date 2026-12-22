import { addDays } from '../../../core/format'
import { channelGroup } from './report'
import type { BuildSocialReport, Level, PostVerdict, SocialPlatformRow, SocialPost, SocialPostRow, SocialWeek } from './types'

/* Social ↔ doanh thu. Hàm thuần, O(n). Mọi so sánh doanh thu ở đây là TƯƠNG QUAN, không phải nhân quả. */

const n0 = (v: number | null | undefined) => (v != null && Number.isFinite(v) ? v : 0)
const eng = (p: SocialPost) => n0(p.likes) + n0(p.shares) + n0(p.saves) + n0(p.comments)
const pct = (v: number, base: number) => (base > 0 ? v / base - 1 : null)
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`
function monday(d: string): string {
  const w = new Date(d + 'T00:00:00Z').getUTCDay() // 0 = CN
  return addDays(d, -((w + 6) % 7))
}
function median(xs: number[]): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
function pearson(xs: number[], ys: number[]): number | null {
  const n = xs.length
  if (n < 3) return null
  let mx = 0, my = 0
  for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i] }
  mx /= n; my /= n
  let sxy = 0, sxx = 0, syy = 0
  for (let i = 0; i < n; i++) { const a = xs[i] - mx, b = ys[i] - my; sxy += a * b; sxx += a * a; syy += b * b }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null
}
/** Social dao động mạnh hơn doanh thu nên ngưỡng rộng hơn. */
function levelSocial(p: number | null): Level {
  if (p == null) return 'unknown'
  if (p <= -0.4) return 'alarm'
  if (p <= -0.2) return 'watch'
  if (p >= 0.2) return 'good'
  return 'ok'
}
const inRange = (d: string, a: string, b: string) => d >= a && d <= b

export const buildSocialReport: BuildSocialReport = (posts, channels, period) => {
  const P = period
  // Doanh thu bán lẻ theo ngày (bỏ B2B)
  const retail = new Map<string, number>()
  const gc = new Map<string, boolean>()
  for (const r of channels) {
    let b2b = gc.get(r.channel)
    if (b2b == null) { b2b = channelGroup(r.channel).isB2B; gc.set(r.channel, b2b) }
    if (b2b) continue
    retail.set(r.sale_date, (retail.get(r.sale_date) ?? 0) + n0(r.net))
  }
  const sumRetail = (a: string, b: string) => { let s = 0, have = 0; for (let d = a; d <= b; d = addDays(d, 1)) { const v = retail.get(d); if (v != null) { s += v; have++ } } return { s, have } }

  const valid = posts.filter((p) => /^\d{4}-\d{2}-\d{2}$/.test(p.post_date))
  let firstPost: string | null = null, lastPost: string | null = null
  for (const p of valid) {
    if (!firstPost || p.post_date < firstPost) firstPost = p.post_date
    if (!lastPost || p.post_date > lastPost) lastPost = p.post_date
  }

  // Kỳ này / kỳ trước
  const cur = valid.filter((p) => inRange(p.post_date, P.from, P.to))
  const prev = valid.filter((p) => inRange(p.post_date, P.prevFrom, P.prevTo))
  const tot = (xs: SocialPost[]) => xs.reduce((a, p) => ({ posts: a.posts + 1, views: a.views + n0(p.views), engagement: a.engagement + eng(p) }), { posts: 0, views: 0, engagement: 0 })
  const tc = tot(cur), tp = tot(prev)
  // Kỳ trước nằm ngoài khoảng có số social → không so (tránh "giảm 100%" giả)
  const prevCovered = firstPost != null && P.prevFrom >= firstPost
  const pctViews = prevCovered ? pct(tc.views, tp.views) : null
  const pctPosts = prevCovered ? pct(tc.posts, tp.posts) : null

  const rc = sumRetail(P.from, P.to), rp = sumRetail(P.prevFrom, P.prevTo)
  const retailPct = rc.have > 0 && rp.have > 0 ? pct(rc.s / rc.have, rp.s / rp.have) : null

  // Theo nền tảng
  const plat = new Map<string, SocialPlatformRow>()
  const row = (k: string) => {
    let r = plat.get(k)
    if (!r) { r = { platform: k, posts: 0, views: 0, engagement: 0, prevPosts: 0, prevViews: 0, pctViews: null, level: 'unknown' }; plat.set(k, r) }
    return r
  }
  for (const p of cur) { const r = row(p.platform); r.posts++; r.views += n0(p.views); r.engagement += eng(p) }
  for (const p of prev) { const r = row(p.platform); r.prevPosts++; r.prevViews += n0(p.views) }
  // Kỳ ngày: vài bài/ngày, so từng nền tảng chỉ là nhiễu → không chấm mức
  for (const r of plat.values()) { r.pctViews = prevCovered ? pct(r.views, r.prevViews) : null; r.level = P.mode === 'day' ? 'unknown' : levelSocial(r.pctViews) }
  const platforms = [...plat.values()].filter((r) => r.posts > 0 || r.prevPosts > 0).sort((a, b) => b.views - a.views || b.prevViews - a.prevViews)

  // Đánh giá từng bài: so trung vị view cùng nền tảng + định dạng (90 ngày đến `to`)
  const from90 = addDays(P.to, -89)
  const byPF = new Map<string, number[]>(), byP = new Map<string, number[]>()
  for (const p of valid) {
    if (p.views == null || !inRange(p.post_date, from90, P.to)) continue
    const k = `${p.platform}|${p.format}`
    ;(byPF.get(k) ?? byPF.set(k, []).get(k)!).push(p.views)
    ;(byP.get(p.platform) ?? byP.set(p.platform, []).get(p.platform)!).push(p.views)
  }
  const medPF = new Map<string, number | null>(), medP = new Map<string, number | null>()
  for (const [k, v] of byPF) medPF.set(k, v.length >= 5 ? median(v) : null)
  for (const [k, v] of byP) medP.set(k, v.length >= 5 ? median(v) : null)

  const postRows: SocialPostRow[] = cur.map((p) => {
    const med = medPF.get(`${p.platform}|${p.format}`) ?? medP.get(p.platform) ?? null
    const vs = p.views != null && med != null && med > 0 ? p.views / med : null
    const verdict: PostVerdict = vs == null ? 'unknown' : vs >= 1.5 ? 'good' : vs <= 0.5 ? 'weak' : 'ok'
    // D+1..D+3 so đúng 3 ngày đó tuần trước; cần đủ 6 ngày có số
    let a = 0, b = 0, ok = true
    for (let k = 1; k <= 3 && ok; k++) {
      const x = retail.get(addDays(p.post_date, k)), y = retail.get(addDays(p.post_date, k - 7))
      if (x == null || y == null) ok = false
      else { a += x; b += y }
    }
    return { post: p, engagement: eng(p), viewsVsMedian: vs, verdict, revLift3: ok && b > 0 ? a / b - 1 : null }
  }).sort((x, y) => n0(y.post.views) - n0(x.post.views))

  // 12 tuần: views social + bán lẻ (chỉ các tuần từ tuần có bài đầu tiên)
  const weeks: SocialWeek[] = []
  const endW = monday(P.to)
  const wkIdx = new Map<string, SocialWeek>()
  for (let i = 11; i >= 0; i--) {
    const ws = addDays(endW, -7 * i)
    if (!firstPost || addDays(ws, 6) < firstPost) continue
    const we = addDays(ws, 6) > P.to ? P.to : addDays(ws, 6)
    const r = sumRetail(ws, we)
    const noData = !lastPost || ws > lastPost
    const w: SocialWeek = { weekStart: ws, label: ddmm(ws), posts: noData ? null : 0, views: noData ? null : 0, engagement: noData ? null : 0, retail: r.s, retailDays: r.have }
    weeks.push(w); wkIdx.set(ws, w)
  }
  for (const p of valid) {
    if (p.post_date > P.to) continue
    const w = wkIdx.get(monday(p.post_date))
    if (w && w.posts != null) { w.posts++; w.views = (w.views ?? 0) + n0(p.views); w.engagement = (w.engagement ?? 0) + eng(p) }
  }

  // Tương quan: view/ngày (0 cho ngày không đăng, trong khoảng có số social) với % bán lẻ so cùng thứ tuần trước
  const dayViews = new Map<string, number>()
  for (const p of valid) dayViews.set(p.post_date, (dayViews.get(p.post_date) ?? 0) + n0(p.views))
  const corr = [0, 1, 2, 3].map((lag) => {
    const xs: number[] = [], ys: number[] = []
    if (firstPost && lastPost) {
      for (let d = firstPost; d <= lastPost; d = addDays(d, 1)) {
        const t = addDays(d, lag), x = retail.get(t), y = retail.get(addDays(t, -7))
        if (x == null || y == null || y <= 0) continue
        xs.push(dayViews.get(d) ?? 0); ys.push(x / y - 1)
      }
    }
    return { lag, r: pearson(xs, ys), n: xs.length }
  })
  const best = corr.filter((c) => c.r != null).sort((a, b) => Math.abs(b.r!) - Math.abs(a.r!))[0]
  const fmtR = (r: number) => r.toFixed(2).replace('.', ',').replace('-', '−')
  let verdict: string
  if (!valid.length) verdict = 'Chưa có số bài đăng social.'
  else if (!best || best.n < 14) verdict = `Chưa đủ ngày để đối chiếu với doanh thu (${best?.n ?? 0} ngày có cả hai số, cần ≥ 14).`
  else if (Math.abs(best.r!) < 0.3) verdict = `Chưa thấy view đi cùng doanh thu: r cao nhất ${fmtR(best.r!)} (trễ ${best.lag} ngày, ${best.n} ngày).`
  else if (best.r! >= 0.4) verdict = `View đi cùng doanh thu sau ${best.lag} ngày: r = ${fmtR(best.r!)} (${best.n} ngày). Đây là tương quan, chưa chứng minh nhân quả.`
  else if (best.r! <= -0.4) verdict = `View ngược chiều doanh thu (r = ${fmtR(best.r!)}, trễ ${best.lag} ngày): nhiều khả năng do yếu tố khác (lễ, B2B, thời tiết).`
  else verdict = `Liên hệ yếu: r = ${fmtR(best.r!)} (trễ ${best.lag} ngày, ${best.n} ngày).`

  return {
    hasData: valid.length > 0,
    firstPost, lastPost,
    period: { posts: tc.posts, views: tc.views, engagement: tc.engagement, prevPosts: tp.posts, prevViews: tp.views, prevEngagement: tp.engagement, pctViews, pctPosts, level: P.mode === 'day' ? 'unknown' : levelSocial(pctViews) },
    retailPct,
    platforms, weeks, posts: postRows, corr, verdict,
  }
}
