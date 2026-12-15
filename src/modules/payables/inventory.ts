import { loadTable, saveTable, uid } from '../../core/demo'
import type { Cell } from '../../core/excel'
import { isDemo, sb } from '../../core/supabase'
import { DEFAULT_CODE, type Priority, type Term } from './aging'
import { plain, type PayOrder } from './logic'

export interface IvtRow {
  code: string
  name: string
  opening: number
  purchases: number
  returns: number
  payments: number
  closing: number
}
export type IvtBalance = IvtRow & { id: string; as_of: string; period_from?: string | null }
export interface IvtLink { partner_id: string; code: string }

const toNumber = (v: Cell) => (typeof v === 'number' ? Math.round(v) : Number(String(v ?? '').replace(/[^\d-]/g, '')) || 0)

// TODO(handoff): Nhập công nợ NCC từ file xuất Inventory — bộ đọc này chưa thử với file Excel thật, còn vài nhà cung cấp chưa gắn người nhận — xuất một file thật, nhập ở tab "Còn nợ", so tổng nợ cuối kỳ với Inventory rồi gắn nốt
/** Đọc file xuất từ Inventory: Công nợ → Báo cáo theo dõi → Công nợ nhà cung cấp */
export function parseInventory(table: Cell[][]): IvtRow[] {
  const head = table.findIndex((r) => r.some((c) => /MA (NHA CUNG CAP|NCC)/.test(plain(c))))
  if (head < 0) throw new Error('Không thấy cột "Mã nhà cung cấp". Hãy dùng file xuất từ báo cáo Công nợ nhà cung cấp của Inventory.')
  // Tiêu đề có thể trải hai dòng (tên cột và ký hiệu), gộp lại để dò
  const width = Math.max(table[head].length, table[head + 1]?.length ?? 0)
  const titles = Array.from({ length: width }, (_, i) => plain(`${table[head][i] ?? ''} ${table[head + 1]?.[i] ?? ''}`))
  const col = (re: RegExp) => titles.findIndex((t) => re.test(t))
  const c = {
    code: col(/MA (NHA CUNG CAP|NCC)/), name: col(/TEN (NHA CUNG CAP|NCC)/), opening: col(/NO DAU KY/),
    purchases: col(/TIEN MUA/), returns: col(/TRA HANG/), payments: col(/THANH TOAN/), closing: col(/NO CUOI KY/),
  }
  if (c.name < 0 || c.closing < 0) throw new Error('File thiếu cột "Tên nhà cung cấp" hoặc "Nợ cuối kỳ".')
  const out = new Map<string, IvtRow>()
  for (const r of table.slice(head + 1)) {
    const code = String(r[c.code] ?? '').trim()
    const name = String(r[c.name] ?? '').trim()
    if (!code || !name || /MA (NHA CUNG CAP|NCC)/.test(plain(code))) continue
    const get = (i: number) => (i < 0 ? 0 : toNumber(r[i]))
    out.set(code, { code, name, opening: get(c.opening), purchases: get(c.purchases), returns: get(c.returns), payments: get(c.payments), closing: get(c.closing) })
  }
  if (!out.size) throw new Error('Không đọc được dòng nhà cung cấp nào trong file.')
  return [...out.values()]
}

const isoOf = (d: string, m: string, y: string) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`

/** Kỳ báo cáo ghi ở phần đầu file, vd "Từ ngày 01/11/2026 đến ngày 30/11/2026". Không thấy thì trả về null. */
export function parsePeriod(table: Cell[][]): { from: string; to: string } | null {
  const text = table.slice(0, 15).map((r) => r.map((c) => plain(c)).join(' ')).join(' ')
  const m = text.match(/TU( NGAY)?:?\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*(DEN|-|~)( NGAY)?:?\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/)
  if (!m) return null
  const from = isoOf(m[2], m[3], m[4]), to = isoOf(m[7], m[8], m[9])
  return from <= to ? { from, to } : null
}

const missing = (e: { code?: string } | null) => e?.code === '42P01' || e?.code === 'PGRST205'

/** Lần nhập mới nhất. Trả về null khi chưa chạy migration 0027. */
export async function latestBalances(): Promise<IvtBalance[] | null> {
  if (isDemo) {
    const all = loadTable<IvtBalance>('pay_ivt_balances', () => [])
    const last = all.map((x) => x.as_of).sort().pop()
    return all.filter((x) => x.as_of === last)
  }
  const top = await sb().from('pay_ivt_balances').select('as_of').order('as_of', { ascending: false }).limit(1)
  if (missing(top.error)) return null
  if (top.error) throw top.error
  const asOf = (top.data?.[0] as { as_of: string } | undefined)?.as_of
  if (!asOf) return []
  const { data, error } = await sb().from('pay_ivt_balances').select('*').eq('as_of', asOf).limit(1000)
  if (error) throw error
  return (data as IvtBalance[]).map((x) => ({ ...x, period_from: x.period_from ?? null, opening: Number(x.opening), purchases: Number(x.purchases), returns: Number(x.returns), payments: Number(x.payments), closing: Number(x.closing) }))
}

export const totalDebt = (rows: IvtBalance[]) => rows.reduce((s, r) => s + Math.max(0, r.closing), 0)

const noColumn = (e: { code?: string } | null) => e?.code === 'PGRST204' || e?.code === '42703'
const NEED_0039 = 'Hãy chạy file 0039_payable_terms.sql trong Supabase rồi thử lại.'

/** Lưu một lần chốt số. Nhập lại cùng ngày thì thay số cũ của ngày đó. periodFrom: ngày đầu kỳ của file (để tính tuổi nợ). */
export async function saveBalances(asOf: string, rows: IvtRow[], periodFrom: string | null = null): Promise<void> {
  if (isDemo) {
    const keep = loadTable<IvtBalance>('pay_ivt_balances', () => []).filter((x) => x.as_of !== asOf)
    saveTable('pay_ivt_balances', [...keep, ...rows.map((r) => ({ ...r, id: uid(), as_of: asOf, period_from: periodFrom }))])
    return
  }
  const del = await sb().from('pay_ivt_balances').delete().eq('as_of', asOf)
  if (del.error) throw del.error
  let res = await sb().from('pay_ivt_balances').insert(rows.map((r) => ({ ...r, as_of: asOf, ...(periodFrom ? { period_from: periodFrom } : {}) })))
  // Chưa chạy 0039 thì vẫn lưu được số, chỉ thiếu ngày đầu kỳ
  if (periodFrom && noColumn(res.error)) res = await sb().from('pay_ivt_balances').insert(rows.map((r) => ({ ...r, as_of: asOf })))
  if (res.error) throw res.error
}

/** Sửa ngày đầu kỳ của một lần chốt số */
export async function setPeriodFrom(asOf: string, periodFrom: string): Promise<void> {
  if (isDemo) {
    saveTable('pay_ivt_balances', loadTable<IvtBalance>('pay_ivt_balances', () => []).map((x) => (x.as_of === asOf ? { ...x, period_from: periodFrom } : x)))
    return
  }
  const { error } = await sb().from('pay_ivt_balances').update({ period_from: periodFrom }).eq('as_of', asOf)
  if (noColumn(error)) throw new Error(NEED_0039)
  if (error) throw error
}

/** Hạn trả và mức ưu tiên theo mã NCC Inventory. Chưa chạy 0039 thì trả về rỗng (dùng hạn mặc định). */
export async function listTerms(): Promise<Term[]> {
  if (isDemo) return loadTable<Term>('pay_ivt_terms', () => [])
  const { data, error } = await sb().from('pay_ivt_terms').select('code, term_days, priority, note').limit(2000)
  if (missing(error)) return []
  if (error) throw error
  return (data as Term[]).map((t) => ({ ...t, term_days: Number(t.term_days), priority: Number(t.priority) as Priority }))
}

export async function saveTerm(t: Term): Promise<void> {
  const row = { code: t.code, term_days: Math.max(0, Math.round(t.term_days)), priority: t.priority, note: t.note ?? '' }
  if (isDemo) {
    saveTable('pay_ivt_terms', [...loadTable<Term>('pay_ivt_terms', () => []).filter((x) => x.code !== t.code), row])
    return
  }
  const { error } = await sb().from('pay_ivt_terms').upsert(row, { onConflict: 'code' })
  if (missing(error)) throw new Error(NEED_0039)
  if (error) throw error
}

/** Bỏ hạn riêng, quay về hạn mặc định */
export async function deleteTerm(code: string): Promise<void> {
  if (code === DEFAULT_CODE) return
  if (isDemo) {
    saveTable('pay_ivt_terms', loadTable<Term>('pay_ivt_terms', () => []).filter((x) => x.code !== code))
    return
  }
  const { error } = await sb().from('pay_ivt_terms').delete().eq('code', code)
  if (error) throw error
}

export async function listLinks(): Promise<IvtLink[]> {
  if (isDemo) return loadTable<IvtLink>('pay_ivt_links', () => [])
  const { data, error } = await sb().from('pay_ivt_links').select('*').limit(1000)
  if (missing(error)) return []
  if (error) throw error
  return data as IvtLink[]
}

export async function setLink(partnerId: string, code: string | null): Promise<void> {
  if (isDemo) {
    const keep = loadTable<IvtLink>('pay_ivt_links', () => []).filter((x) => x.partner_id !== partnerId)
    saveTable('pay_ivt_links', code ? [...keep, { partner_id: partnerId, code }] : keep)
    return
  }
  const { error } = code
    ? await sb().from('pay_ivt_links').upsert({ partner_id: partnerId, code }, { onConflict: 'partner_id' })
    : await sb().from('pay_ivt_links').delete().eq('partner_id', partnerId)
  if (error) throw error
}

const COMMON = new Set('CONG TY CTY CT TNHH CP CO PHAN THUONG MAI TM DICH VU DV VA SAN XUAT SX MOT THANH VIEN MTV THUC PHAM NONG HO KINH DOANH DOANH NGHIEP'.split(' '))
const words = (s: string) => plain(s).replace(/[^A-Z0-9 ]/g, ' ').split(' ').filter((w) => w.length > 1 && !COMMON.has(w))

/** Gợi ý nhà cung cấp Inventory theo tên. Chỉ gợi ý, người dùng bấm mới gắn. */
export function suggestCode(partnerName: string, rows: IvtBalance[]): string {
  const mine = new Set(words(partnerName))
  let best = '', score = 1
  for (const r of rows) {
    const n = words(r.name).filter((w) => mine.has(w)).length
    if (n > score) { score = n; best = r.code }
  }
  return best
}

export interface Suspect { order: PayOrder; reason: string }

const dot = (s: string) => plain(s).match(/\bDOT\s*(\d+)/)?.[1] ?? ''
const month = (s: string) => plain(s).match(/\bTHANG\s*(\d{1,2})/)?.[1] ?? ''

/**
 * Lệnh đang chờ duyệt có thể chi hai lần: hóa đơn đó đã có lệnh đã chi đủ tiền,
 * hoặc có hai lệnh chờ giống hệt nhau. Các đợt khác nhau và các tháng khác nhau không tính là trùng.
 */
export function suspectOrders(orders: PayOrder[]): Suspect[] {
  const out: Suspect[] = []
  const seen = new Map<string, PayOrder>()
  for (const o of orders) {
    if (o.status !== 'pending' || !o.invoice_no) continue
    const same = (p: PayOrder) => p.account_no === o.account_no && p.invoice_no === o.invoice_no
    const paid = orders.filter((p) => p.status === 'paid' && same(p)
      && (!dot(o.note) || dot(p.note) === dot(o.note))
      && (!month(o.note) || !month(p.note) || month(p.note) === month(o.note)))
    const sum = paid.reduce((s, p) => s + p.amount, 0)
    if (sum >= o.amount * 0.99) { out.push({ order: o, reason: `Hóa đơn ${o.invoice_no} đã chi ${sum.toLocaleString('vi-VN')}đ` }); continue }
    const key = [o.account_no, o.invoice_no, o.amount, dot(o.note), month(o.note)].join('|')
    const twin = seen.get(key)
    if (twin) out.push({ order: o, reason: `Giống lệnh ${twin.order_no ?? ''} đang chờ, kiểm xem có phải chia hai đợt không` })
    else seen.set(key, o)
  }
  return out
}
