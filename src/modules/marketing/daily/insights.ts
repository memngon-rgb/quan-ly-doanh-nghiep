/**
 * "Tập trung vào đâu" + đoạn tóm tắt gửi Zalo cho Báo cáo kinh doanh ngày (Marketing).
 * Chỉ diễn giải số đã tính ở report.ts / products.ts — không suy đoán nguyên nhân.
 */
import { money, num, pct, short, vnDate } from '../../../core/format'
import type {
  BuildInsights, Compare, DailyReport, Insight, Level, LaunchResult, ProductReport, ProductRow, SegmentRow, SummaryText,
} from './types'

/* ------------------------------------------------------------------ helpers */

const MINUS = '−'
const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']

/** 'YYYY-MM-DD' → thứ trong tuần theo giờ máy (không qua UTC). */
function weekday(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return WEEKDAYS[new Date(y, m - 1, d).getDay()]
}
/** Viết thường chữ "thứ" khi đứng giữa câu: "thứ Năm", "Chủ nhật" giữ nguyên. */
const weekdayMid = (date: string) => weekday(date).replace(/^Thứ/, 'thứ')
const ddmm = (date: string) => vnDate(date).slice(0, 5)

/** +12% / −8% / 0% (làm tròn đến 1%). */
function sp(v: number | null | undefined): string {
  if (v == null || !isFinite(v)) return '—'
  const r = Math.round(v * 100) / 100
  if (r === 0) return '0%'
  return `${r > 0 ? '+' : MINUS}${pct(Math.abs(r))}`
}
/** Số tiền rút gọn không dấu. */
const amt = (n: number) => short(Math.abs(n))
/** Số tiền rút gọn có dấu: +1,2 tr / −2,1 tr. */
const samt = (n: number) => `${n >= 0 ? '+' : MINUS}${amt(n)}`

const change = (value: number, base: number | null): number | null =>
  base != null && base > 0 ? (value - base) / base : null

const LEVEL_RANK: Record<Level, number> = { alarm: 0, watch: 1, good: 2, ok: 3, unknown: 4 }
const STATUS: Record<Level, string> = {
  alarm: '🔴 BÁO ĐỘNG', watch: '🟠 CẦN CHÚ Ý', ok: '🟢 ỔN', good: '🟢 TỐT', unknown: '⚪ CHƯA ĐỦ DỮ LIỆU',
}

interface Ranked extends Insight { impact: number }

/** Một câu ngắn so sánh với các mốc của một Compare tiền. */
function vsBenchmarks(c: Compare, wdMid: string): string {
  const parts: string[] = []
  if (c.sameWeekdayLastWeek != null) parts.push(`${wdMid} tuần trước ${amt(c.sameWeekdayLastWeek)} (${sp(change(c.value, c.sameWeekdayLastWeek))})`)
  if (c.avg28 != null) parts.push(`TB 28 ngày ${amt(c.avg28)} (${sp(change(c.value, c.avg28))})`)
  return parts.join('; ')
}

/* ------------------------------------------------------------------ rules */

function overallInsight(r: DailyReport): Ranked | null {
  const { net, orders, aov } = r.retail
  if (net.sameWeekdayAvg == null || net.pctVsSameWeekdayAvg == null) return null
  const p = net.pctVsSameWeekdayAvg
  const wdMid = weekdayMid(r.date)
  const rounded = Math.round(Math.abs(p) * 100) / 100
  const title = rounded === 0
    ? `Doanh thu bán lẻ ngang TB cùng thứ (${amt(net.value)})`
    : `Doanh thu bán lẻ ${p < 0 ? 'thấp' : 'cao'} hơn TB cùng thứ ${pct(rounded)}`

  const lines: string[] = [`Ngày ${ddmm(r.date)}: ${amt(net.value)}, TB cùng thứ ${amt(net.sameWeekdayAvg)}.`]
  const bench = vsBenchmarks(net, wdMid)
  if (bench) lines.push(`So ${bench}.`)

  const o = orders.pctVsSameWeekdayAvg
  const a = aov.pctVsSameWeekdayAvg
  const facts = `${num(orders.value)} đơn (${sp(o)}), TB ${amt(aov.value)}/đơn (${sp(a)}) so TB cùng thứ`
  if (o != null && a != null && rounded >= 0.03) {
    const down = p < 0
    const oMove = down ? -o : o // > 0 nghĩa là cùng chiều với doanh thu
    const aMove = down ? -a : a
    let driver: string
    if (oMove > 0 && aMove > 0 && Math.abs(o - a) < 0.03) driver = down ? 'Giảm do cả số đơn lẫn giá trị đơn' : 'Tăng nhờ cả số đơn lẫn giá trị đơn'
    else if (oMove >= aMove) driver = down ? 'Giảm chủ yếu do ít đơn hơn' : 'Tăng chủ yếu nhờ nhiều đơn hơn'
    else driver = down ? 'Giảm chủ yếu do giá trị TB/đơn thấp hơn' : 'Tăng chủ yếu nhờ giá trị TB/đơn cao hơn'
    lines.push(`${driver}: ${facts}.`)
  } else if (orders.value > 0) {
    lines.push(`${facts}.`)
  }
  return { level: net.level, title, detail: lines.join(' '), impact: Math.abs(net.value - net.sameWeekdayAvg) }
}

/** Kênh / chi nhánh kéo giảm mạnh nhất và tăng tốt nhất. */
function segmentInsights(r: DailyReport, rows: SegmentRow[], kind: 'kênh' | 'chi nhánh'): Ranked[] {
  const out: Ranked[] = []
  const withC = rows.filter((s) => s.contribution != null)
  if (!withC.length) return out
  const gap = r.retail.net.sameWeekdayAvg != null ? r.retail.net.value - r.retail.net.sameWeekdayAvg : null

  const describe = (s: SegmentRow) => {
    const bits = [`${amt(s.net.value)} · ${num(s.orders.value)} đơn`]
    if (s.orders.pctVsSameWeekdayAvg != null) bits.push(`số đơn ${sp(s.orders.pctVsSameWeekdayAvg)} so TB cùng thứ`)
    if (s.aov != null) bits.push(`TB ${amt(s.aov)}/đơn`)
    bits.push(`chiếm ${pct(Math.round(s.share * 100) / 100)} doanh thu bán lẻ`)
    return bits.join(', ')
  }

  const worst = withC.reduce((m, s) => (s.contribution! < m.contribution! ? s : m))
  const wc = worst.contribution!
  if (wc < 0 && (Math.abs(wc) >= 1_000_000 || (gap != null && gap < 0 && Math.abs(wc) >= 0.3 * Math.abs(gap)))) {
    const level: Level = worst.net.level === 'unknown' || worst.net.level === 'good' ? 'watch' : worst.net.level
    let detail = `${worst.label}: ${describe(worst)}.`
    if (gap != null && gap < 0) detail += ` Chiếm ${pct(Math.min(1, Math.round((wc / gap) * 100) / 100))} mức hụt chung (${amt(gap)}).`
    if (level === 'alarm' || level === 'watch') detail += ` Cần xem ${kind} này có gì khác thường.`
    out.push({
      level,
      title: `${worst.label} giảm ${amt(wc)} so với TB cùng thứ (${sp(worst.net.pctVsSameWeekdayAvg)})`,
      detail,
      impact: Math.abs(wc),
    })
  }

  const best = withC.reduce((m, s) => (s.contribution! > m.contribution! ? s : m))
  const bc = best.contribution!
  if (bc >= 1_000_000) {
    out.push({
      level: 'good',
      title: `${best.label} tăng ${amt(bc)} so với TB cùng thứ (${sp(best.net.pctVsSameWeekdayAvg)})`,
      detail: `${best.label}: ${describe(best)}. Nên giữ nhịp ${kind} này.`,
      impact: bc,
    })
  }
  return out
}

function productInsights(p: ProductReport): Ranked[] {
  const out: Ranked[] = []
  const lag = p.itemsLag ? ` Số liệu món mới đến ngày ${ddmm(p.date)}.` : ''
  const mix = (row: ProductRow) => {
    const top = row.channelMix.filter((c) => c.share >= 0.1).slice(0, 3)
    return top.length ? ` Bán qua: ${top.map((c) => `${c.label} ${pct(Math.round(c.share * 100) / 100)}`).join(', ')}.` : ''
  }
  const base = (row: ProductRow) =>
    `7 ngày qua ${amt(row.revenue7)} · ${num(row.qty7)} phần; TB 7 ngày của 4 tuần trước ${row.baseRevenue7 != null ? amt(row.baseRevenue7) : '—'}.`

  // Món tăng/giảm đo so với xu hướng chung của chuỗi (products.ts đã xếp sẵn theo mức chênh này)
  const chainF = 1 + (p.chainPct7 ?? 0)
  const excess = (r: ProductRow) => (r.baseRevenue7 == null ? 0 : r.revenue7 - r.baseRevenue7 * chainF)
  const vsChain = (r: ProductRow) => (p.chainPct7 != null && Math.abs(p.chainPct7) >= 0.05 ? `; cả chuỗi ${sp(p.chainPct7)}, nên so với chuỗi là ${sp(r.rel7)}` : '')
  const fall = p.falling[0]
  if (fall && excess(fall) <= -500_000) {
    out.push({
      level: 'watch',
      title: `${fall.name} giảm mạnh hơn chuỗi: ${sp(fall.pct7)} trong 7 ngày`,
      detail: `${base(fall).replace(/\.$/, "")}${vsChain(fall)}.${mix(fall)}${lag}`,
      impact: Math.abs(excess(fall)),
    })
  }
  const rise = p.rising[0]
  if (rise && excess(rise) >= 500_000) {
    out.push({
      level: 'good',
      title: `${rise.name} bán tốt hơn chuỗi: ${sp(rise.pct7)} trong 7 ngày`,
      detail: `${base(rise).replace(/\.$/, "")}${vsChain(rise)}.${mix(rise)} Nên ưu tiên đẩy món này.${lag}`,
      impact: excess(rise),
    })
  }

  if (p.weak.length) {
    const names = p.weak.slice(0, 3).map((r) => r.name).join(', ') + (p.weak.length > 3 ? '…' : '')
    const rev = p.weak.reduce((s, r) => s + r.revenue7, 0)
    const share = p.weak.reduce((s, r) => s + r.share7, 0)
    out.push({
      level: 'watch',
      title: `${p.weak.length} món bán yếu: ${names}`,
      detail: `Cả nhóm chỉ ${amt(rev)} trong 7 ngày (${pct(Math.round(share * 1000) / 1000)} doanh thu bán lẻ). Cân nhắc đẩy bán hoặc bỏ khỏi menu.${lag}`,
      impact: rev,
    })
  }
  return out
}

function launchInsight(l: LaunchResult): Ranked | null {
  const show = l.verdict === 'weak' || l.verdict === 'effective' || (l.verdict === 'watch' && l.days <= 21)
  if (!show) return null
  const name = l.launch.name
  const reason = l.reasons[0] ?? ''
  const perDay = l.qtyPerDayLast7 != null ? `${num(l.qtyPerDayLast7)} phần/ngày (7 ngày gần nhất)` : null
  const head = [`Ngày thứ ${l.days} kể từ ra mắt`, perDay, l.revenueTotal > 0 ? `tổng ${amt(l.revenueTotal)}` : null]
    .filter(Boolean).join(', ')
  const detail = [reason, `${head}.`].filter(Boolean).join(' ').trim()
  const weekly = l.days > 0 ? (l.revenueTotal / l.days) * 7 : 0
  if (l.verdict === 'weak') return { level: 'watch', title: `Món mới «${name}» đang bán yếu`, detail, impact: weekly }
  if (l.verdict === 'effective') return { level: 'good', title: `Món mới «${name}» đang hiệu quả`, detail, impact: weekly }
  return { level: 'watch', title: `Món mới «${name}»: cần theo dõi thêm`, detail, impact: weekly }
}

function b2bInsight(r: DailyReport): Ranked | null {
  if (!(r.b2b.net > 0)) return null
  const vs = r.b2b.avg28 != null && r.b2b.avg28 > 0 ? ` TB 28 ngày ${amt(r.b2b.avg28)}/ngày.` : ''
  return {
    level: 'ok',
    title: `B2B ${amt(r.b2b.net)} (${num(r.b2b.orders)} đơn)`,
    detail: `Đơn B2B (${money(r.b2b.net)}) không tính vào so sánh bán lẻ.${vs}`,
    impact: r.b2b.net,
  }
}

/* ------------------------------------------------------------------ exports */

export const buildInsights: BuildInsights = (r, p, launches) => {
  if (!r.hasData) {
    return [{
      level: 'unknown',
      title: `Chưa có số liệu bán hàng ngày ${ddmm(r.date)}`,
      detail: 'Dữ liệu iPOS thường về vào buổi sáng. Vui lòng xem lại sau.',
    }]
  }
  const all: Ranked[] = []
  const push = (x: Ranked | null) => { if (x) all.push(x) }
  // Ý tổng luôn đứng đầu (là câu trả lời "hôm qua thế nào"), các ý còn lại xếp theo mức độ và số tiền
  const head = overallInsight(r)
  all.push(...segmentInsights(r, r.channels, 'kênh'))
  if (r.branches.length > 1) all.push(...segmentInsights(r, r.branches, 'chi nhánh'))
  all.push(...productInsights(p))
  for (const l of launches) push(launchInsight(l))
  push(b2bInsight(r))

  const rest = all.sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level] || b.impact - a.impact)
  return (head ? [head, ...rest] : rest)
    .slice(0, 6)
    .map(({ level, title, detail }) => ({ level, title, detail }))
}

function range(low: number, high: number): string {
  if (low >= 1e6 && high >= 1e6 && high < 1e9) {
    const f = (v: number) => (v / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })
    return `${f(low)}–${f(high)} tr`
  }
  return `${short(low)}–${short(high)}`
}

const segLine = (rows: SegmentRow[], max: number) => {
  const parts = rows.slice(0, max).map((s) => {
    const c = s.net.pctVsSameWeekdayAvg
    return c == null ? `${s.label} ${amt(s.net.value)}` : `${s.label} ${amt(s.net.value)} (${sp(c)})`
  })
  return parts.join(' · ') + (rows.length > max ? ' · …' : '')
}

export const summaryText: SummaryText = (r, p, insights) => {
  const wd = weekday(r.date)
  const wdMid = weekdayMid(r.date)
  const head = `BÁO CÁO NGÀY ${wd} ${vnDate(r.date)}`
  if (!r.hasData) return `${head}\nChưa có số liệu bán hàng ngày ${vnDate(r.date)}. Vui lòng xem lại sau.`

  const L: string[] = [head, `Tình hình: ${STATUS[r.retail.net.level]}`]

  const { net, orders, aov } = r.retail
  const cmp: string[] = []
  if (net.pctVsSameWeekdayAvg != null) cmp.push(`${sp(net.pctVsSameWeekdayAvg)} so TB ${wdMid}`)
  const d7 = change(net.value, net.sameWeekdayLastWeek)
  if (d7 != null) cmp.push(`${sp(d7)} so ${wdMid} tuần trước`)
  const retail = [`Bán lẻ: ${amt(net.value)}${cmp.length ? ` (${cmp.join(', ')})` : ''}`, `${num(orders.value)} đơn`]
  if (orders.value > 0) retail.push(`TB ${amt(aov.value)}/đơn`)
  L.push(retail.join(' · '))

  if (r.b2b.net > 0) L.push(`B2B: ${amt(r.b2b.net)} (không tính vào so sánh)`)
  if (r.channels.length) L.push(`Kênh: ${segLine(r.channels, 5)}`)
  if (r.branches.length > 1) L.push(`Chi nhánh: ${segLine(r.branches, 4)}`)

  const lagNote = p.itemsLag ? `, số liệu món đến ${ddmm(p.date)}` : ''
  if (p.top.length) {
    L.push(`Món bán chạy (7 ngày${lagNote}): ${p.top.slice(0, 3).map((x) => `${x.name} ${amt(x.revenue7)}`).join(' · ')}`)
  }
  const mv = (rows: ProductRow[]) => rows.slice(0, 2).map((x) => (x.rel7 != null ? `${x.name} (${sp(x.rel7)} so chuỗi)` : x.name)).join(', ')
  const moves: string[] = []
  if (p.rising.length) moves.push(`Đang tăng: ${mv(p.rising)}`)
  if (p.falling.length) moves.push(`Đang giảm: ${mv(p.falling)}`)
  if (moves.length) L.push(moves.join(' · '))

  if (r.forecast) {
    const f = r.forecast
    L.push(`Dự báo ${weekday(f.date)} ${ddmm(f.date)}: ~${amt(f.expected)} (${range(f.low, f.high)})`)
  }

  const focus = insights.filter((i) => i.level !== 'ok' && i.level !== 'unknown').slice(0, 3)
  const pick = focus.length ? focus : insights.slice(0, 3)
  if (pick.length) {
    L.push('Tập trung:')
    pick.forEach((i, k) => L.push(`${k + 1}) ${i.title}`))
  }
  return L.join('\n')
}
