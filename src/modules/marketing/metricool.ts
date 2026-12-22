import type { SocialPost } from './daily/types'

/**
 * Đọc file bài đăng xuất từ Metricool (Phân tích → mạng xã hội → Bài đăng → tải CSV/Excel).
 * Metricool đặt tên cột theo ngôn ngữ giao diện và theo từng mạng, nên nhận cột bằng danh sách tên đồng nghĩa
 * (Anh / Việt / Tây Ban Nha). Nền tảng lấy từ link bài, không có link thì từ cột mạng hoặc tên file.
 */
export type Cell = { v: string | number | null; link?: string }
export interface MetricoolResult {
  rows: SocialPost[]
  skipped: { reason: string; count: number; sample: string }[]
  /** Cột nào đã dùng làm "lượt xem" (để người nhập kiểm) */
  viewsFrom: string | null
  dateOrder: 'ymd' | 'dmy' | 'mdy' | 'serial'
}

const fold = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// Thứ tự trong mỗi danh sách = độ ưu tiên. So khớp nguyên cụm đã bỏ dấu.
const COLS = {
  date: ['date', 'published', 'publish date', 'publication date', 'created', 'created time', 'fecha', 'ngay', 'ngay dang', 'thoi gian', 'thoi gian dang'],
  url: ['link', 'url', 'permalink', 'post link', 'post url', 'enlace', 'duong dan', 'lien ket'],
  title: ['text', 'content', 'description', 'caption', 'title', 'message', 'post', 'texto', 'contenido', 'descripcion', 'noi dung', 'mo ta', 'tieu de', 'van ban'],
  type: ['type', 'post type', 'media type', 'format', 'tipo', 'loai', 'dinh dang'],
  network: ['network', 'social network', 'platform', 'red', 'red social', 'mang', 'mang xa hoi', 'nen tang', 'kenh'],
  likes: ['likes', 'like', 'reactions', 'me gusta', 'reacciones', 'luot thich', 'thich', 'cam xuc', 'luot cam xuc'],
  comments: ['comments', 'comment', 'comentarios', 'binh luan', 'luot binh luan'],
  shares: ['shares', 'share', 'reposts', 'compartidos', 'compartir', 'chia se', 'luot chia se'],
  saves: ['saved', 'saves', 'save', 'guardados', 'luu', 'da luu', 'luot luu'],
} as const
// Lượt xem: ưu tiên "views" thật, rồi tới lượt phát video, cuối cùng mới tới hiển thị / tiếp cận.
const VIEW_COLS = ['views', 'view', 'video views', 'plays', 'video plays', 'reproducciones', 'visualizaciones', 'luot xem', 'luot xem video', 'xem',
  'impressions', 'impresiones', 'luot hien thi', 'hien thi', 'reach', 'alcance', 'luot tiep can', 'tiep can']

function findHeader(grid: (Cell | undefined)[][]): number {
  for (let i = 0; i < Math.min(grid.length, 15); i++) {
    const h = grid[i].map((c) => fold(c?.v))
    const has = (keys: readonly string[]) => h.some((x) => keys.includes(x))
    if (has(COLS.date) && (has(VIEW_COLS) || has(COLS.likes))) return i
  }
  return -1
}
export const looksLikeMetricool = (grid: (Cell | undefined)[][]) => findHeader(grid) >= 0

export function platformOf(url: string | null, hint: string): string | null {
  const s = `${url ?? ''} ${fold(hint)}`.toLowerCase()
  if (/tiktok/.test(s)) return 'TikTok'
  if (/threads\.(net|com)|\bthreads\b/.test(s)) return 'Threads'
  if (/instagram|instagr\.am|\big\b/.test(s)) return 'Instagram'
  if (/facebook|fb\.watch|fb\.com|\bfb\b/.test(s)) return 'Facebook'
  if (/youtube|youtu\.be/.test(s)) return 'YouTube'
  if (/linkedin/.test(s)) return 'LinkedIn'
  if (/twitter|x\.com/.test(s)) return 'X'
  return null
}

/** Định dạng bài theo đúng nhãn đang dùng trong Content Planner: Reel · Video · Album · Ảnh · Bài */
export function formatOf(type: string, platform: string, url: string | null): string {
  const t = fold(type)
  if (platform === 'TikTok') return 'Video'
  if (/reel/.test(t) || /\/reels?\//.test(url ?? '')) return 'Reel'
  if (/carousel|album|carrusel|sidecar/.test(t)) return 'Album'
  if (/video/.test(t)) return platform === 'Threads' ? 'Video' : 'Reel'
  if (/image|photo|picture|imagen|foto|anh|hinh/.test(t)) return 'Ảnh'
  if (/text|status|link|texto|bai|van ban/.test(t)) return 'Bài'
  return t ? type.trim() : ''
}

/** Link gọn để so trùng giữa các nguồn: bỏ query/hash, www., m., dấu / cuối. */
export function normUrl(u: string): string {
  try {
    const x = new URL(u)
    const host = x.hostname.toLowerCase().replace(/^(www|m|mobile|web)\./, '')
    return `${host}${x.pathname.replace(/\/+$/, '')}`.toLowerCase()
  } catch { return u.trim().toLowerCase() }
}

export function toCount(v: string | number | null | undefined): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null
  let s = String(v ?? '').trim().replace(/\s/g, '')
  if (!s || s === '-' || s === '—') return null
  const m = s.match(/^([\d.,]+)([kKmM])$/)
  if (m) {   // 1,2K · 3.4M
    const n = Number(m[1].replace(',', '.'))
    return Number.isFinite(n) ? Math.round(n * (/k/i.test(m[2]) ? 1e3 : 1e6)) : null
  }
  if (!/^\d[\d.,]*$/.test(s)) return null
  // "1.234" / "1,234" / "1.234.567" là phân cách hàng nghìn; số lẻ kiểu "12.5" (tỷ lệ) không phải số đếm → làm tròn
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ''))
  s = s.replace(',', '.')
  const n = Number(s)
  return Number.isFinite(n) ? Math.round(n) : null
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
  ene: 1, abr: 4, ago: 8, dic: 12 }
const ymd = (y: number, m: number, d: number) =>
  y > 1990 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null

/** Thứ tự ngày/tháng của cả cột: phần nào có giá trị > 12 thì đó là ngày. Không phân biệt được thì theo kiểu Việt (ngày trước). */
function detectOrder(vals: (string | number | null)[]): MetricoolResult['dateOrder'] {
  let dmy = 0; let mdy = 0; let iso = 0; let serial = 0
  for (const v of vals) {
    if (typeof v === 'number') { serial++; continue }
    const s = String(v ?? '').trim()
    if (/^\d{4}-\d{1,2}-\d{1,2}/.test(s)) { iso++; continue }
    const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/)
    if (!m) continue
    if (+m[1] > 12) dmy++
    else if (+m[2] > 12) mdy++
  }
  if (serial && serial >= iso) return 'serial'
  if (iso && !dmy && !mdy) return 'ymd'
  return mdy > dmy ? 'mdy' : 'dmy'
}
export function parseDate(v: string | number | null, order: MetricoolResult['dateOrder']): string | null {
  if (typeof v === 'number') {
    if (v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000).toISOString().slice(0, 10)
    if (v > 1e9) return new Date((v > 1e12 ? v : v * 1000) + 7 * 3600000).toISOString().slice(0, 10)   // epoch → giờ VN
    return null
  }
  const s = String(v ?? '').trim()
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return ymd(+m[1], +m[2], +m[3])
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/)
  if (m) {
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]
    return order === 'mdy' ? ymd(y, +m[1], +m[2]) : ymd(y, +m[2], +m[1])
  }
  m = s.match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/)            // Nov 5, 2026
  if (m && MONTHS[m[1].toLowerCase()]) return ymd(+m[3], MONTHS[m[1].toLowerCase()], +m[2])
  m = s.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})/)            // 5 Nov 2026
  if (m && MONTHS[m[2].toLowerCase()]) return ymd(+m[3], MONTHS[m[2].toLowerCase()], +m[1])
  return null
}

export function parseMetricool(grid: (Cell | undefined)[][], fileName: string): MetricoolResult {
  const h = findHeader(grid)
  if (h < 0) throw new Error('Không nhận ra file Metricool: cần dòng tiêu đề có cột ngày (Date/Ngày) và cột lượt xem hoặc like.')
  const head = grid[h].map((c) => fold(c?.v))
  const col = (keys: readonly string[]) => { for (const k of keys) { const i = head.indexOf(k); if (i >= 0) return i } return -1 }
  const ci = Object.fromEntries(Object.entries(COLS).map(([k, keys]) => [k, col(keys)])) as Record<keyof typeof COLS, number>
  const views = col(VIEW_COLS)
  const body = grid.slice(h + 1)
  const order = detectOrder(body.map((r) => r[ci.date]?.v ?? null))
  const fileNet = platformOf(null, fileName.replace(/\.[^.]+$/, ''))

  const rows: SocialPost[] = []
  const bad = new Map<string, { count: number; sample: string }>()
  const skip = (reason: string, sample: string) => { const b = bad.get(reason) ?? { count: 0, sample }; b.count++; bad.set(reason, b) }
  body.forEach((r, i) => {
    const at = (k: number) => (k >= 0 ? r[k] : undefined)
    if (!r.some((c) => c?.v != null && String(c.v).trim() !== '')) return
    const line = `dòng ${h + i + 2}`
    const date = parseDate(at(ci.date)?.v ?? null, order)
    if (!date) { skip('thiếu hoặc sai ngày', line); return }
    const rawUrl = (at(ci.url)?.link ?? String(at(ci.url)?.v ?? '')).trim() || (at(ci.title)?.link ?? '')
    const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : null
    const platform = platformOf(url, String(at(ci.network)?.v ?? '')) ?? fileNet
    if (!platform) { skip('không biết nền tảng (không có link, cột mạng hay tên mạng trong tên file)', line); return }
    const title = String(at(ci.title)?.v ?? '').replace(/\s+/g, ' ').trim().slice(0, 500)
    rows.push({
      post_date: date, platform, format: formatOf(String(at(ci.type)?.v ?? ''), platform, url), url, title,
      views: toCount(at(views)?.v), likes: toCount(at(ci.likes)?.v), shares: toCount(at(ci.shares)?.v),
      saves: toCount(at(ci.saves)?.v), comments: toCount(at(ci.comments)?.v),
    })
  })
  return {
    rows, skipped: [...bad].map(([reason, b]) => ({ reason, ...b })),
    viewsFrom: views >= 0 ? String(grid[h][views]?.v ?? '') : null, dateOrder: order,
  }
}

/** CSV của Metricool: dấu phân cách , hoặc ; (tùy ngôn ngữ), có thể có BOM, ô có xuống dòng trong ngoặc kép. */
export function parseCsv(text: string): Cell[][] {
  const t = text.replace(/^\uFEFF/, '')
  const nl = t.indexOf('\n')
  const first = nl < 0 ? t : t.slice(0, nl)
  const counts = [',', ';', '\t'].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])
  const sep = counts[0][0]
  const out: Cell[][] = []
  let row: Cell[] = []; let cur = ''; let q = false
  const push = () => { row.push({ v: cur }); cur = '' }
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (q) {
      if (ch === '"') { if (t[i + 1] === '"') { cur += '"'; i++ } else q = false }
      else cur += ch
    } else if (ch === '"' && cur === '') q = true
    else if (ch === sep) push()
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++
      push(); out.push(row); row = []
    } else cur += ch
  }
  if (cur !== '' || row.length) { push(); out.push(row) }
  return out
}
