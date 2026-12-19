import type { Cell } from '../../../core/excel'
import { normText } from '../ipos'
import { ROWS, UNITS, UNIT_MATCH, computeTotals, sumItems, val, type Unit, type Values } from './template'

export interface SheetRead {
  values: Values
  /** Dòng có số trên form nhưng không nhận ra (form đã thêm dòng mới) */
  unmatched: { row: number; label: string; total: number }[]
  /** Dòng của khung web không thấy trên form */
  missing: string[]
  /** Nhãn tháng ở ô đầu form, ví dụ "THÁNG 11.2026" */
  title: string
}

/** "1.234.567 đ" → 1234567; "-89.000 đ" → -89000; ô số giữ nguyên */
export function cellMoney(c: Cell): number | null {
  if (typeof c === 'number') return Math.round(c)
  const s = String(c ?? '').trim()
  if (!s || s.includes('%') || /^(true|false)$/i.test(s)) return null
  const neg = /^-|^\(/.test(s)
  const d = s.replace(/[^\d]/g, '')
  if (!d) return null
  return (neg ? -1 : 1) * Number(d)
}

/**
 * Đọc form P&L tháng (tab "P&L T11"…) đã xuất CSV/Excel hoặc dán từ Google Sheets.
 * Tìm cột đơn vị theo tên ở dòng tiêu đề, dòng theo nhãn và thứ tự — không cố định vị trí ô.
 */
/** dòng có trên form nhưng web không dùng (chị đã bỏ) */
const SKIP = ['kq sau chi dau tu (truoc']

export function readPnlSheet(rows: Cell[][]): SheetRead {
  // 1) dòng tiêu đề có tên các đơn vị
  let headIdx = -1
  const col: Partial<Record<Unit | 'ALL', number>> = {}
  for (let i = 0; i < Math.min(rows.length, 8) && headIdx < 0; i++) {
    const n = rows[i].map(normText)
    if (n.some((x) => x === 'cuu long') && n.some((x) => x === 'thao dien')) {
      headIdx = i
      for (const k of Object.keys(UNIT_MATCH) as (Unit | 'ALL')[]) {
        const at = n.findIndex((x) => x === UNIT_MATCH[k])
        if (at >= 0) col[k] = at
      }
    }
  }
  if (headIdx < 0) throw new Error('Không thấy dòng tiêu đề có tên cửa hàng (Cửu Long, Thảo Điền…). Hãy chọn đúng tab P&L tháng.')
  const missingUnits = UNITS.filter((u) => col[u] === undefined)
  if (missingUnits.length) throw new Error(`Form thiếu cột: ${missingUnits.join(', ')}`)

  // 2) đọc dòng theo thứ tự khung
  const values: Values = {}
  const found = new Set<string>()
  const unmatched: SheetRead['unmatched'] = []
  let ptr = 0
  for (let i = headIdx + 1; i < rows.length; i++) {
    const row = rows[i]
    const a = String(row[0] ?? '').trim()
    const b = String(row[1] ?? '').trim()
    const label = normText(b && normText(b) !== 'tong' ? b : a)
    if (!label || SKIP.some((x) => label.startsWith(x))) continue
    let hit = -1
    for (let k = ptr; k < Math.min(ROWS.length, ptr + 40); k++) {
      const m = ROWS[k].match
      if (m && (label === m || label.startsWith(m))) { hit = k; break }
    }
    const nums: Partial<Record<Unit, number>> = {}
    let any = false
    for (const u of UNITS) { const v = cellMoney(row[col[u]!]); if (v !== null) { nums[u] = v; any = true } }
    if (hit < 0) {
      const t = cellMoney(row[col.ALL ?? -1] ?? null) ?? 0
      if (any && t !== 0) unmatched.push({ row: i + 1, label: b || a, total: t })
      continue
    }
    ptr = hit + 1
    found.add(ROWS[hit].id)
    values[ROWS[hit].id] = nums
  }
  const missing = ROWS.filter((x) => x.match && !x.optional && !found.has(x.id)).map((x) => x.label)
  return { values, unmatched, missing, title: String(rows[0]?.[0] ?? '').trim() }
}

/**
 * Chuẩn hoá số đọc từ form thành số dùng cho web:
 * - nhóm "Lương BOH" lệch với cộng dòng → phần lệch vào dòng "BH NLĐ công ty đóng thay".
 * - các nhóm còn lại lệch thì giữ nguyên, báo ở bảng đối chiếu.
 */
export function normalizeActual(read: Values): Values {
  const v: Values = JSON.parse(JSON.stringify(read))
  const boh = sumItems('boh').filter((x) => x.id !== 'boh.bh_thay')
  v['boh.bh_thay'] = {}
  for (const u of UNITS) {
    const diff = val(read, 'boh', u) - boh.reduce((s, x) => s + val(read, x.id, u), 0)
    if (diff) v['boh.bh_thay'][u] = diff
  }
  return v
}

export interface Check { label: string; unit: string; sheet: number; calc: number }

/** So sánh số tổng trên form với số web tự cộng lại từ dòng chi tiết */
export function reconcile(read: Values, norm: Values): Check[] {
  const calc = computeTotals(norm)
  const out: Check[] = []
  const ids = ROWS.filter((x) => (x.kind === 'group' && !x.leaf) || x.kind === 'result' || x.kind === 'section').map((x) => x.id)
  for (const id of ids) {
    if (!read[id]) continue
    for (const u of UNITS) {
      const s = read[id][u]
      if (s === undefined) continue
      const c = val(calc, id, u)
      if (Math.abs(s - c) >= 1) out.push({ label: ROWS.find((x) => x.id === id)!.label, unit: u, sheet: s, calc: c })
    }
  }
  return out
}
