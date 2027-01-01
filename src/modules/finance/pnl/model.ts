/**
 * MÔ HÌNH P&L THEO NGÀY + FORECAST THÁNG (Mềm Ngon).
 * - Ngày đã có số (≤ ngày chốt): doanh thu, VAT đầu ra từ D5/iPOS; giá vốn NVL từ công thức × giá vốn Inventory (food cost);
 *   chi phí phát sinh lấy từ Thu chi cửa hàng theo ngày; chi phí cố định tháng chia đều theo ngày.
 * - Ngày còn lại: dự báo theo trung bình N ngày gần nhất × hệ số kịch bản.
 * Không phân bổ chi phí bếp tổng / văn phòng về cửa hàng (giữ riêng như form T11).
 */
import { shiftMonth } from '../../../core/format'
import { vatShare } from '../../../core/vat'
import { normText } from '../ipos'
import type { Category } from '../types'
import { CHANNELS, ROWS, STORES, UNITS, computeTotals, val, type Channel, type Unit, type Values } from './template'

export type Mode = 'fixed' | 'pct' | 'ledger' | 'foodcost'
export const MODE_LABEL: Record<Mode, string> = {
  fixed: 'Cố định tháng',
  pct: '% doanh thu',
  ledger: 'Thu chi theo ngày',
  foodcost: 'Công thức × food cost',
}
export type Scenario = 'base' | 'cons' | 'up'
export const SCEN_LABEL: Record<Scenario, string> = { base: 'Cơ sở', cons: 'Thận trọng', up: 'Tích cực' }

export interface LineDriver { mode: Mode; value: number; source?: string; note?: string }
export interface Drivers {
  v: 1
  period: string
  /** ngày chốt chọn tay; trống = ngày cuối có đủ doanh thu mọi cửa hàng đang mở */
  cutoff?: string
  avgDays: number
  scenario: Scenario
  scen: Record<Scenario, { revFactor: number; nvlDelta: number; extra: Partial<Record<Unit, number>> }>
  /** tỷ lệ VAT đầu vào / đầu ra */
  vatInRatio: number
  /** lãi kinh doanh mong muốn cả tháng (toàn công ty) */
  target: number
  /** cửa hàng đóng cửa trong kỳ */
  closed: Unit[]
  lines: Record<string, LineDriver>
  updatedAt?: string
}

export const key = (line: string, u: Unit) => `${line}|${u}`

/** Dòng nhập được (chi tiết, không phải dòng tổng / dòng xem) */
export const INPUT_ROWS = ROWS.filter((r) => (r.kind === 'item' && r.id !== 'vat_out' && r.id !== 'vat_in' && r.group !== 'gross' && r.group !== 'ded') || (r.kind === 'group' && r.leaf))

export function defaultDrivers(period: string): Drivers {
  return {
    v: 1, period, avgDays: 7, scenario: 'base',
    scen: {
      base: { revFactor: 1, nvlDelta: 0, extra: {} },
      cons: { revFactor: 0.9, nvlDelta: 0.02, extra: {} },
      up: { revFactor: 1.1, nvlDelta: 0, extra: {} },
    },
    vatInRatio: 0.5103, target: 0, closed: period >= '2026-12' ? ['NT'] : [], lines: {},
  }
}

/* ======================= Dữ liệu thực tế đã tải ======================= */
export interface Live {
  days: string[]
  /** ngày cuối có doanh thu của từng cửa hàng */
  lastDay: Partial<Record<Unit, string>>
  /** unit → ngày → kênh → {gross, net} */
  rev: Partial<Record<Unit, Record<string, Partial<Record<Channel, { gross: number; net: number }>>>>>
  vat: Partial<Record<Unit, Record<string, number>>>
  food: Partial<Record<Unit, Record<string, number>>>
  /** dòng P&L → unit → ngày → số tiền (từ Thu chi) */
  ledger: Record<string, Partial<Record<Unit, Record<string, number>>>>
  unmapped: { name: string; unit: Unit | 'CTY'; amount: number; count: number }[]
  utility: Partial<Record<Unit, { month: string; electric: number; water: number }>>
  foodMissing: boolean
}

/** Chi nhánh workspace → đơn vị P&L (theo tên) */
export function unitOfBranch(name: string): Unit | 'CTY' | null {
  const n = normText(name)
  if (n.includes('cuu long')) return 'CL'
  if (n.includes('thao dien')) return 'TD'
  if (n.includes('nguyen trai')) return 'NT'
  if (n.includes('cong ty') || n.includes('van phong') || n.includes('bep')) return 'CTY'
  return null
}

/**
 * Danh mục Thu chi → dòng P&L (chỉ dùng cho dòng đang để "Thu chi theo ngày").
 * null = không đưa vào P&L theo ngày (doanh thu, lương lấy từ HRM, nhập hàng tính bằng giá vốn, chuyển nội bộ, nợ…).
 * 'unmapped' = khoản chi chưa biết dòng → hiện ở bảng "cần chị xác nhận", không tự gộp vào chi khác.
 */
export function lineOfCategory(c: Pick<Category, 'name' | 'type' | 'grp' | 'pl_section'>): string | null | 'unmapped' {
  const n = normText(c.name)
  const sec = c.pl_section || ''
  if (c.type === 'income') return sec === 'other_income' ? 'thu_khac' : null
  if (['revenue', 'transfer', 'cogs_nvl', 'cogs_supplies', 'debt', 'invest', 'deduct'].includes(sec) && !/quang cao|ads/.test(n)) return null
  if (c.grp === 'payroll' || /^luong|bhxh|bao hiem/.test(n)) return /bao ve|gui xe/.test(n) ? 'foh.bao_ve' : null
  if (/quang cao|ads|media/.test(n)) return 'mkt.media_app'
  if (sec === 'event' || /su kien/.test(n)) return 'khac.su_kien'
  if (/thue mat bang|tien nha|thue nha/.test(n)) return 'thue_mb'
  if (/may rua/.test(n)) return 'tien_ich.may_rua'
  if (/dien thoai/.test(n)) return 'tien_ich.dien_thoai'
  if (/nuoc uong/.test(n)) return 'khac.nuoc_uong'
  if (/^tien dien|^dien\b/.test(n)) return 'tien_ich.dien'
  if (/^tien nuoc|^nuoc\b/.test(n)) return 'tien_ich.nuoc'
  if (/\brac\b/.test(n)) return 'tien_ich.rac'
  if (/wifi|internet/.test(n)) return 'tien_ich.wifi'
  if (/phi dich vu/.test(n)) return 'tien_ich.phi_dv'
  if (/xe van/.test(n)) return 'khac.xe_van'
  if (/ship|giao hang|van chuyen|grab express|ahamove/.test(n)) {
    if (/hotline|khach/.test(n)) return 'khac.ship_hotline'
    if (/ncc|nha cung cap/.test(n)) return /tai lieu/.test(n) ? 'khac.ship_tl_ncc' : 'khac.ship_ncc'
    if (/bep|van phong|vp/.test(n)) return 'khac.ship_bt'
    if (/noi bo|cua hang|chi nhanh/.test(n)) return 'khac.ship_ch'
    return 'unmapped'
  }
  if (/in an/.test(n)) return 'khac.in_an'
  if (/sua chua|bao tri/.test(n)) return 'khac.sua_chua'
  if (/gui xe/.test(n)) return 'khac.gui_xe'
  if (/do cung|cung/.test(n)) return 'khac.do_cung'
  if (/diet chuot|con trung/.test(n)) return 'khac.diet_chuot'
  if (/hoan tien|huy bill/.test(n)) return 'khac.hoan_tien'
  if (/nop tien|phi ngan hang/.test(n)) return 'khac.phi_nop_tien'
  if (/test mon/.test(n)) return 'khac.test_mon'
  if (/ccdc|hang ngay|di cho/.test(n)) return 'khac.ccdc_ngay'
  return 'unmapped'
}

/* ======================= Số mặc định từ T11 ======================= */
/** Chỉ VTTH và hoá phẩm/CCDC tính theo tỷ lệ T11 (kiểm kho 1–3 lần/tháng, không trừ kho theo ngày) */
const STORE_PCT = new Set(['vtth', 'hvs'])

/** Số mặc định cho một dòng × đơn vị khi chị chưa chỉnh */
export function defaultLine(line: string, u: Unit, base: Values | null, live: Live | null, d: Drivers): LineDriver {
  const t11 = base ? val(base, line, u) : 0
  const net11 = base ? val(base, 'net', u) : 0
  const isStore = STORES.includes(u)
  if (d.closed.includes(u)) return { mode: 'fixed', value: 0, source: t11 ? `Đóng cửa — T11 có ${t11.toLocaleString('vi-VN')}đ, cần chị xác nhận khoản phát sinh` : 'Đóng cửa' }
  if (['thu_khac'].includes(line) && isStore) return { mode: 'ledger', value: 0, source: 'Thu khác trong Thu chi' }
  if (line.startsWith('dau_tu.') || line.startsWith('tra_no.')) return { mode: 'fixed', value: 0, source: 'Chị nhập theo kế hoạch (ngoài P&L)' }
  if (isStore && line === 'nvl') return { mode: 'foodcost', value: net11 ? t11 / net11 : 0.35, source: 'Công thức × giá vốn Inventory; ngày chưa có số bán món dùng % T11' }
  if (isStore && STORE_PCT.has(line)) return { mode: 'pct', value: net11 ? t11 / net11 : 0, source: '% doanh thu gồm thuế theo T11; số kiểm kho thay khi có' }
  if (isStore && (line === 'tien_ich.dien' || line === 'tien_ich.nuoc')) {
    const ut = live?.utility[u]
    const amt = ut ? (line === 'tien_ich.dien' ? ut.electric : ut.water) : 0
    if (amt) return { mode: 'fixed', value: amt, source: `Tab Điện nước, hoá đơn tháng ${ut!.month.slice(5, 7)}/${ut!.month.slice(0, 4)}` }
  }
  if (isStore && line === 'mkt.media_app') return { mode: 'ledger', value: t11, source: 'Quảng cáo app (Grab/Shopee trừ thẳng) trong Thu chi; ngày còn lại theo trung bình' }
  if (isStore && line.startsWith('khac.')) return { mode: 'ledger', value: t11, source: 'Thu chi cửa hàng theo ngày; ngày còn lại theo trung bình' }
  if (line.startsWith('foh.') || line.startsWith('boh.') || ['bep.luong', 'bep.luong_tv', 'bep.tncn', 'bep.bh_cty'].includes(line))
    return { mode: 'fixed', value: t11, source: 'Lương dự kiến = T11, chờ skill HRM cập nhật' }
  return { mode: 'fixed', value: t11, source: t11 ? 'Theo T11' : '' }
}

export const lineOf = (line: string, u: Unit, base: Values | null, live: Live | null, d: Drivers): LineDriver & { custom: boolean } => {
  const c = d.lines[key(line, u)]
  return c ? { ...c, custom: true } : { ...defaultLine(line, u, base, live, d), custom: false }
}

/* ======================= Tính theo ngày ======================= */
export interface DayRow { date: string; actual: boolean; v: Values }
export interface Result {
  cutoff: string
  remaining: string[]
  elapsed: string[]
  days: DayRow[]
  mtd: Values
  rest: Values
  month: Values
  /** biên đóng góp trên doanh thu gồm thuế (sau biến phí và VAT) */
  margin: Partial<Record<Unit, number>>
  vatRate: Partial<Record<Unit, number>>
  avgNet: Partial<Record<Unit, number>>
}

const add = (v: Values, id: string, u: Unit, n: number) => { if (!n) return; (v[id] ??= {})[u] = (v[id][u] ?? 0) + n }
const sumValues = (list: Values[]): Values => {
  const out: Values = {}
  for (const v of list) for (const id of Object.keys(v)) for (const u of UNITS) add(out, id, u, v[id][u] ?? 0)
  return out
}

/** Ngày chốt tự động: ngày cuối mà mọi cửa hàng đang mở đều đã có doanh thu */
export function autoCutoff(live: Live, d: Drivers): string {
  const open = STORES.filter((u) => !d.closed.includes(u))
  const ends = open.map((u) => live.lastDay[u]).filter(Boolean) as string[]
  if (!ends.length) return ''
  return ends.sort()[0]
}

export function compute(live: Live, d: Drivers, base: Values | null): Result {
  const cutoff = d.cutoff || autoCutoff(live, d)
  const s = d.scen[d.scenario]
  const nDays = live.days.length
  const elapsed = live.days.filter((x) => cutoff && x <= cutoff)
  const remaining = live.days.filter((x) => !cutoff || x > cutoff)
  const window = elapsed.slice(-Math.max(1, d.avgDays))

  // trung bình kênh / ngày, tỷ lệ VAT, tỷ lệ food cost
  const avg: Partial<Record<Unit, Partial<Record<Channel, { gross: number; net: number }>>>> = {}
  const vatRate: Result['vatRate'] = {}
  const foodRate: Partial<Record<Unit, number>> = {}
  const avgNet: Result['avgNet'] = {}
  for (const u of STORES) {
    const a: Partial<Record<Channel, { gross: number; net: number }>> = {}
    for (const day of window) for (const [c, x] of Object.entries(live.rev[u]?.[day] ?? {})) {
      const t = (a[c as Channel] ??= { gross: 0, net: 0 }); t.gross += x!.gross / window.length; t.net += x!.net / window.length
    }
    avg[u] = a
    avgNet[u] = Object.values(a).reduce((s2, x) => s2 + x!.net, 0)
    let net = 0, vat = 0, fNet = 0, fCost = 0
    for (const day of elapsed) {
      const dn = Object.values(live.rev[u]?.[day] ?? {}).reduce((s2, x) => s2 + x!.net, 0)
      net += dn; vat += live.vat[u]?.[day] ?? 0
      const f = live.food[u]?.[day]
      if (f) { fNet += dn; fCost += f }
    }
    // chưa có ngày thật: lấy tỷ lệ tháng trước, quy về thuế suất tháng này (T1/2027 đổi 8% → 10%); không có nữa thì tính theo thuế suất
    const sh = vatShare(d.period)
    vatRate[u] = net > 0 ? vat / net : base && val(base, 'net', u) ? (val(base, 'vat_out', u) / val(base, 'net', u)) * (sh / vatShare(shiftMonth(d.period, -1))) : sh
    if (fNet > 0) foodRate[u] = fCost / fNet
  }

  const days: DayRow[] = live.days.map((date) => {
    const actual = elapsed.includes(date)
    const v: Values = {}
    for (const u of STORES) {
      if (d.closed.includes(u) && !actual) continue
      const src = actual ? live.rev[u]?.[date] ?? {} : avg[u] ?? {}
      const f = actual ? 1 : s.revFactor
      for (const c of CHANNELS) {
        const x = src[c.id]
        if (!x) continue
        add(v, `gross.${c.id}`, u, x.gross * f)
        add(v, `ded.${c.id}`, u, (x.gross - x.net) * f)
      }
      const extra = !actual && remaining.length ? (s.extra[u] ?? 0) / remaining.length : 0
      if (extra) add(v, 'gross.B2B', u, extra)
      const net = CHANNELS.reduce((t, c) => t + val(v, `gross.${c.id}`, u) - val(v, `ded.${c.id}`, u), 0)
      const vatOut = actual ? live.vat[u]?.[date] ?? 0 : net * (vatRate[u] ?? 0)
      add(v, 'vat_out', u, vatOut)
    }
    for (const u of UNITS) {
      const net = CHANNELS.reduce((t, c) => t + val(v, `gross.${c.id}`, u) - val(v, `ded.${c.id}`, u), 0)
      add(v, 'vat_in', u, val(v, 'vat_out', u) * d.vatInRatio)
      for (const row of INPUT_ROWS) {
        const L = lineOf(row.id, u, base, live, d)
        let amt = 0
        if (L.mode === 'fixed') amt = L.value / nDays
        else if (L.mode === 'pct') amt = L.value * net
        else if (L.mode === 'foodcost') {
          const f = live.food[u]?.[date]
          const rate = (foodRate[u] ?? L.value) + (actual ? 0 : s.nvlDelta)
          amt = actual && f ? f : rate * net
        } else if (L.mode === 'ledger') {
          const led = live.ledger[row.id]?.[u]
          if (actual) amt = led?.[date] ?? 0
          else {
            const mtd = elapsed.reduce((t, x) => t + (led?.[x] ?? 0), 0)
            amt = mtd && elapsed.length ? mtd / elapsed.length : L.value / nDays
          }
        }
        add(v, row.id, u, amt)
      }
    }
    return { date, actual, v: computeTotals(v) }
  })

  const raw = (list: DayRow[]) => computeTotals(sumValues(list.map((x) => x.v)))
  const mtd = raw(days.filter((x) => x.actual))
  const rest = raw(days.filter((x) => !x.actual))
  const month = raw(days)

  // biên đóng góp: 1 − biến phí/doanh thu − VAT phải nộp/doanh thu
  const margin: Result['margin'] = {}
  for (const u of STORES) {
    let varRate = 0
    for (const row of INPUT_ROWS) {
      const L = lineOf(row.id, u, base, live, d)
      if (L.mode === 'pct') varRate += L.value
      if (L.mode === 'foodcost') varRate += (foodRate[u] ?? L.value) + s.nvlDelta
    }
    margin[u] = 1 - varRate - (vatRate[u] ?? 0) * (1 - d.vatInRatio)
  }
  return { cutoff, remaining, elapsed, days, mtd, rest, month, margin, vatRate, avgNet }
}

export const sumAll = (v: Values, id: string) => UNITS.reduce((s, u) => s + val(v, id, u), 0)

/** Chi phí không theo doanh thu (cố định + Thu chi) của khoảng ngày, theo đơn vị */
export function fixedOf(v: Values, u: Unit, live: Live, d: Drivers, base: Values | null): number {
  let t = 0
  for (const row of INPUT_ROWS) {
    if (row.id.startsWith('dau_tu.') || row.id.startsWith('tra_no.') || row.id === 'thu_khac') continue
    const L = lineOf(row.id, u, base, live, d)
    if (L.mode === 'fixed' || L.mode === 'ledger') t += val(v, row.id, u)
  }
  return t
}

export interface Need {
  /** doanh thu gồm thuế cần cho mỗi ngày còn lại */
  perDay: number | null
  total: number | null
  /** cả tháng (để đặt target) */
  monthRevenue: number | null
  margin: number
}

/**
 * Doanh thu cần để đạt lãi mong muốn (0 = hoà vốn).
 * scope 'ALL' = toàn công ty (gánh cả bếp tổng, văn phòng); hoặc một cửa hàng (chỉ chi phí của cửa hàng đó).
 */
export function need(r: Result, live: Live, d: Drivers, base: Values | null, scope: Unit | 'ALL', target: number): Need {
  const units: Unit[] = scope === 'ALL' ? UNITS : [scope]
  const stores = STORES.filter((u) => units.includes(u) && !d.closed.includes(u))
  const w = stores.map((u) => Math.max(0, r.avgNet[u] ?? 0))
  const wSum = w.reduce((a, b) => a + b, 0)
  const margin = stores.length ? stores.reduce((s, u, i) => s + (r.margin[u] ?? 0) * (wSum ? w[i] / wSum : 1 / stores.length), 0) : 0
  const sum = (v: Values, id: string) => units.reduce((s, u) => s + val(v, id, u), 0)
  const fixedRest = units.reduce((s, u) => s + fixedOf(r.rest, u, live, d, base), 0)
  const fixedMonth = units.reduce((s, u) => s + fixedOf(r.month, u, live, d, base), 0)
  const mtdResult = sum(r.mtd, 'lai_lo')
  if (margin <= 0) return { perDay: null, total: null, monthRevenue: null, margin }
  const total = Math.max(0, (target - mtdResult + fixedRest) / margin)
  return {
    total,
    perDay: r.remaining.length ? total / r.remaining.length : null,
    monthRevenue: (target + fixedMonth) / margin,
    margin,
  }
}
