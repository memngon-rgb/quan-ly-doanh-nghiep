import { DEMO_USER_ID, loadTable, saveTable, uid } from '../../core/demo'
import { isDemo, sb } from '../../core/supabase'
import { nextSlipNo } from './cashLogic'

export type ShiftKind = 'open' | 'close'
export type Shift = 'morning' | 'evening'

export interface ShiftReport {
  id: string; branch_id: string; report_date: string; shift: Shift; kind: ShiftKind
  sections: Record<string, string>; photos: string[]
  author: string | null; reviewed_by: string | null; reviewed_at: string | null; review_note: string
}
export interface AppReview {
  id: string; branch_id: string; review_date: string; channel: string
  no_new: boolean; good_count: number; bad_count: number; note: string; incident: string; photos: string[]
  /** Chỉ kênh Google (gmap): điểm sao và tổng số đánh giá đang hiện trên Google Maps. Migration 0039. */
  rating?: number | null; total_count?: number | null
}
export interface Meter {
  id: string; branch_id: string; read_date: string
  electric: number | null; water: number | null; electric_photo: string | null; water_photo: string | null; note: string
  /** Lý do sửa lần gần nhất (bắt buộc khi sửa ngày đã qua). */
  edit_reason?: string
  updated_at?: string | null
}
/** Bản cũ của một dòng chỉ số trước mỗi lần sửa. Bảng store_meter_history. */
export interface MeterHistory { id: number; reading_id: string; changed_at: string; changed_by_name: string; reason: string; before: Meter }
export interface UtilityMonth {
  branch_id: string; month: string; kwh: number | null; m3: number | null; electric_cost: number | null; water_cost: number | null; note: string
  /** Nhập theo đơn giá (0044): đơn giá chưa VAT, % VAT, phí thoát nước gồm VAT. Trống = nhập theo hóa đơn. */
  electric_price?: number | null; electric_vat?: number | null; water_price?: number | null; water_vat?: number | null; water_fee?: number | null
}
const PRICE_COLS = ['electric_price', 'electric_vat', 'water_price', 'water_vat', 'water_fee'] as const

const branchEq = <T extends { eq: (c: string, v: string) => T }>(q: T, b: string): T => (b ? q.eq('branch_id', b) : q)

/* ---------- Ảnh ---------- */
export async function uploadPhoto(branchId: string, blob: Blob): Promise<string> {
  if (isDemo) return ''
  const path = `${branchId}/${uid()}.jpg`
  const { error } = await sb().storage.from('store-photos').upload(path, blob, { contentType: 'image/jpeg' })
  if (error) throw error
  return path
}
export async function photoUrl(path: string): Promise<string> {
  const { data, error } = await sb().storage.from('store-photos').createSignedUrl(path, 120)
  if (error) throw error
  return data.signedUrl
}

/* ---------- Báo cáo ca ---------- */
export async function listShiftReports(branchId: string, from: string, to: string): Promise<ShiftReport[]> {
  if (isDemo) return loadTable<ShiftReport>('store_shift_reports', () => []).filter((r) => (!branchId || r.branch_id === branchId) && r.report_date >= from && r.report_date <= to)
  const { data, error } = await branchEq(sb().from('store_shift_reports').select('*').gte('report_date', from).lte('report_date', to), branchId)
    .order('report_date', { ascending: false }).order('created_at', { ascending: false })
  if (error) throw error
  return data as ShiftReport[]
}
export async function saveShiftReport(r: Omit<ShiftReport, 'id' | 'author' | 'reviewed_by' | 'reviewed_at' | 'review_note'> & { id?: string }): Promise<void> {
  if (isDemo) {
    const rows = loadTable<ShiftReport>('store_shift_reports', () => [])
    const dup = rows.find((x) => x.branch_id === r.branch_id && x.report_date === r.report_date && x.shift === r.shift && x.kind === r.kind)
    if (dup) saveTable('store_shift_reports', rows.map((x) => (x.id === dup.id ? { ...x, ...r, id: dup.id } : x)))
    else saveTable('store_shift_reports', [{ ...r, id: uid(), author: DEMO_USER_ID, reviewed_by: null, reviewed_at: null, review_note: '' }, ...rows])
    return
  }
  const { error } = await sb().from('store_shift_reports').upsert(
    { branch_id: r.branch_id, report_date: r.report_date, shift: r.shift, kind: r.kind, sections: r.sections, photos: r.photos, updated_at: new Date().toISOString() },
    { onConflict: 'branch_id,report_date,shift,kind' },
  )
  if (error) throw error
}
export async function reviewShiftReport(id: string, note: string): Promise<void> {
  if (isDemo) {
    saveTable('store_shift_reports', loadTable<ShiftReport>('store_shift_reports', () => []).map((x) => (x.id === id ? { ...x, reviewed_by: DEMO_USER_ID, reviewed_at: new Date().toISOString(), review_note: note } : x)))
    return
  }
  const { data: u } = await sb().auth.getUser()
  const { error } = await sb().from('store_shift_reports').update({ reviewed_by: u.user?.id, reviewed_at: new Date().toISOString(), review_note: note }).eq('id', id)
  if (error) throw error
}

/* ---------- Đánh giá food app ---------- */
export async function listAppReviews(branchId: string, from: string, to: string): Promise<AppReview[]> {
  if (isDemo) return loadTable<AppReview>('store_app_reviews', () => []).filter((r) => (!branchId || r.branch_id === branchId) && r.review_date >= from && r.review_date <= to)
  const { data, error } = await branchEq(sb().from('store_app_reviews').select('*').gte('review_date', from).lte('review_date', to), branchId).order('review_date', { ascending: false })
  if (error) throw error
  return data as AppReview[]
}
export async function saveAppReviews(rows: Omit<AppReview, 'id'>[]): Promise<void> {
  if (isDemo) {
    const cur = loadTable<AppReview>('store_app_reviews', () => [])
    const key = (r: Omit<AppReview, 'id'>) => `${r.branch_id}|${r.review_date}|${r.channel}`
    const map = new Map(cur.map((r) => [key(r), r]))
    rows.forEach((r) => map.set(key(r), { ...r, id: map.get(key(r))?.id ?? uid() }))
    saveTable('store_app_reviews', [...map.values()])
    return
  }
  // Chỉ gửi rating/total_count khi có nhập, để form vẫn lưu được khi chưa chạy migration 0039.
  const clean = rows.map(({ rating, total_count, ...r }) => (rating == null && total_count == null ? r : { ...r, rating: rating ?? null, total_count: total_count ?? null }))
  const has = clean.some((r) => 'rating' in r)
  const { error } = await sb().from('store_app_reviews').upsert(has ? clean.map((r) => ({ rating: null, total_count: null, ...r })) : clean, { onConflict: 'branch_id,review_date,channel' })
  if (error) {
    if (has && /rating|total_count/.test(error.message)) throw new Error('Chưa có cột điểm Google: cần chạy migration 0039_google_rating.sql trong Supabase SQL Editor.')
    throw error
  }
}

/* ---------- Điện nước ---------- */
export async function listMeters(branchId: string, from: string, to: string): Promise<Meter[]> {
  if (isDemo) return loadTable<Meter>('store_meter_readings', () => []).filter((r) => (!branchId || r.branch_id === branchId) && r.read_date >= from && r.read_date <= to)
  const { data, error } = await branchEq(sb().from('store_meter_readings').select('*').gte('read_date', from).lte('read_date', to), branchId).order('read_date')
  if (error) throw error
  return (data as Meter[]).map((m) => ({ ...m, electric: m.electric === null ? null : Number(m.electric), water: m.water === null ? null : Number(m.water) }))
}
export async function saveMeter(m: Omit<Meter, 'id'>): Promise<void> {
  if (isDemo) {
    const rows = loadTable<Meter>('store_meter_readings', () => [])
    const dup = rows.find((x) => x.branch_id === m.branch_id && x.read_date === m.read_date)
    if (dup) {
      const hist = loadTable<MeterHistory>('store_meter_history', () => [])
      saveTable('store_meter_history', [...hist, { id: Date.now(), reading_id: dup.id, changed_at: new Date().toISOString(), changed_by_name: 'Demo', reason: m.edit_reason ?? '', before: dup }])
    }
    saveTable('store_meter_readings', dup ? rows.map((x) => (x.id === dup.id ? { ...m, id: dup.id } : x)) : [...rows, { ...m, id: uid() }])
    return
  }
  const { error } = await sb().from('store_meter_readings').upsert(m, { onConflict: 'branch_id,read_date' })
  if (error) throw error
}
export async function listMeterHistory(ids: string[]): Promise<MeterHistory[]> {
  if (!ids.length) return []
  if (isDemo) return loadTable<MeterHistory>('store_meter_history', () => []).filter((h) => ids.includes(h.reading_id))
  const { data, error } = await sb().from('store_meter_history').select('id,reading_id,changed_at,changed_by_name,reason,before').in('reading_id', ids).order('changed_at').order('id')
  if (error) throw error
  return data as MeterHistory[]
}
export async function listUtilityMonths(branchId: string): Promise<UtilityMonth[]> {
  if (isDemo) return loadTable<UtilityMonth>('store_utility_monthly', () => []).filter((r) => !branchId || r.branch_id === branchId)
  const base = sb().from('store_utility_monthly').select('*')
  const { data, error } = branchId ? await base.eq('branch_id', branchId) : await base
  if (error) throw error
  const n = (v: number | null | undefined) => (v == null ? null : Number(v))
  return (data as UtilityMonth[]).map((u) => ({
    ...u, kwh: n(u.kwh), m3: n(u.m3),
    electric_price: n(u.electric_price), electric_vat: n(u.electric_vat), water_price: n(u.water_price), water_vat: n(u.water_vat), water_fee: n(u.water_fee),
  }))
}
export async function saveUtilityMonth(u: UtilityMonth): Promise<void> {
  if (isDemo) {
    const rows = loadTable<UtilityMonth>('store_utility_monthly', () => []).filter((x) => !(x.branch_id === u.branch_id && x.month === u.month))
    return saveTable('store_utility_monthly', [...rows, u])
  }
  // Nhập theo hóa đơn: không gửi các cột đơn giá (Supabase chưa chạy 0044 vẫn lưu được)
  const byPrice = PRICE_COLS.some((k) => u[k] != null)
  const body: Record<string, unknown> = { ...u }
  if (!byPrice) for (const k of PRICE_COLS) delete body[k]
  const { error } = await sb().from('store_utility_monthly').upsert(byPrice ? { ...body, ...Object.fromEntries(PRICE_COLS.map((k) => [k, u[k] ?? null])) } : body, { onConflict: 'branch_id,month' })
  if (error && error.code === 'PGRST204') throw new Error('Supabase chưa chạy 0044_utility_price.sql nên chưa lưu được đơn giá.')
  if (error) throw error
}

/* ---------- Vấn đề cần theo dõi (hiện ở Tổng quan cửa hàng) ---------- */
export interface StoreIssue {
  id: string; branch_id: string; issue_date: string; title: string; detail: string
  status: 'open' | 'resolved'; resolved_at: string | null; resolved_note: string
}
export async function listOpenIssues(branchId: string): Promise<StoreIssue[]> {
  if (isDemo) return loadTable<StoreIssue>('store_issues', () => []).filter((r) => r.status === 'open' && (!branchId || r.branch_id === branchId))
  const { data, error } = await branchEq(sb().from('store_issues').select('*').eq('status', 'open'), branchId).order('issue_date')
  if (error) throw error
  return data as StoreIssue[]
}
export async function addIssue(i: { branch_id: string; issue_date: string; title: string; detail: string }): Promise<void> {
  if (isDemo) {
    saveTable('store_issues', [...loadTable<StoreIssue>('store_issues', () => []), { ...i, id: uid(), status: 'open', resolved_at: null, resolved_note: '' }])
    return
  }
  const { error } = await sb().from('store_issues').insert(i)
  if (error) throw error
}
export async function resolveIssue(id: string, note: string): Promise<void> {
  if (isDemo) {
    saveTable('store_issues', loadTable<StoreIssue>('store_issues', () => []).map((x) => (x.id === id ? { ...x, status: 'resolved' as const, resolved_at: new Date().toISOString(), resolved_note: note } : x)))
    return
  }
  const { error } = await sb().from('store_issues').update({ status: 'resolved', resolved_at: new Date().toISOString(), resolved_note: note }).eq('id', id)
  if (error) throw error
}

/* ---------- Quỹ tiền mặt: phiếu nộp tiền (bảng store_cash_handovers) ---------- */
export type HandoverStatus = 'counted' | 'handed' | 'received' | 'cancelled'
export interface CashHandover {
  id: string; branch_id: string; slip_no: string; handover_date: string; period_from: string; period_to: string
  expected: number; amount: number; denoms: Record<string, number>
  payer_name: string; payer_phone: string; payer_role: string
  receiver_name: string; receiver_phone: string; receiver_role: string
  content: string; diff_reason: string; status: HandoverStatus
  destination: '' | 'bank' | 'advance'; dest_note: string
  received_at: string | null; handed_at?: string | null; created_at?: string
}
export type HandoverDraft = Omit<CashHandover, 'id' | 'received_at' | 'created_at'> & { id?: string }

/** true khi Supabase chưa có bảng store_cash_handovers (chưa chạy 0036_cash_fund.sql). */
export let handoverTableMissing = false

export async function listHandovers(branchId: string): Promise<CashHandover[]> {
  if (isDemo) return loadTable<CashHandover>('store_cash_handovers', () => []).filter((h) => !branchId || h.branch_id === branchId)
  let q = sb().from('store_cash_handovers').select('*')
  if (branchId) q = q.eq('branch_id', branchId)
  const { data, error } = await q.order('handover_date', { ascending: false }).order('slip_no', { ascending: false })
  if (error && (error.code === 'PGRST205' || error.code === '42P01')) { handoverTableMissing = true; return [] }
  if (error) throw error
  handoverTableMissing = false
  return (data as CashHandover[]).map((h) => ({ ...h, expected: Number(h.expected), amount: Number(h.amount) }))
}

/**
 * Lưu phiếu, trả về số phiếu đã lưu. Phiếu mới mà số đã có người dùng (máy khác vừa lập, hoặc nháp cũ)
 * thì tự lấy số kế tiếp rồi lưu lại.
 */
export async function saveHandover(h: HandoverDraft): Promise<string> {
  if (isDemo) {
    const rows = loadTable<CashHandover>('store_cash_handovers', () => [])
    const row = { ...h, id: h.id ?? uid(), received_at: h.status === 'received' ? new Date().toISOString() : null } as CashHandover
    saveTable('store_cash_handovers', h.id ? rows.map((x) => (x.id === h.id ? row : x)) : [...rows, row])
    return h.slip_no
  }
  const body = { ...h, updated_at: new Date().toISOString() }
  if (h.id) {
    const { error } = await sb().from('store_cash_handovers').update(body).eq('id', h.id)
    if (error) throw error
    return h.slip_no
  }
  let slipNo = h.slip_no
  for (let i = 0; ; i++) {
    const { error } = await sb().from('store_cash_handovers').insert({ ...body, slip_no: slipNo })
    if (!error) return slipNo
    if (error.code !== '23505' || i >= 3) throw error
    const used = (await listHandovers(h.branch_id)).map((x) => x.slip_no)
    slipNo = nextSlipNo(h.slip_no.split('-')[0], used)
  }
}

/** Xoá phiếu kèm lý do. Chủ xoá được mọi phiếu; người khác chỉ xoá phiếu chưa bàn giao. Lịch sử giữ lại bản đã xoá. */
export async function deleteHandover(id: string, reason: string): Promise<void> {
  if (isDemo) {
    const rows = loadTable<CashHandover>('store_cash_handovers', () => [])
    const h = rows.find((x) => x.id === id)
    if (!h) return
    saveTable('store_cash_handovers', rows.filter((x) => x.id !== id))
    saveTable('store_cash_history', [...loadTable<CashHistory>('store_cash_history', () => []), {
      id: Date.now(), handover_id: id, branch_id: h.branch_id, slip_no: h.slip_no, action: 'delete' as const,
      changed_at: new Date().toISOString(), changed_by_name: 'Người dùng xem thử', reason, before: h, after: null,
    }])
    return
  }
  const { error } = await sb().rpc('delete_cash_handover', { p_id: id, p_reason: reason })
  if (error && (error.code === 'PGRST202' || error.code === '42883')) throw new Error('Supabase chưa chạy 0043_cash_history.sql nên chưa xoá được phiếu.')
  if (error) throw error
}

/** Lịch sử điều chỉnh phiếu nộp tiền (bảng store_cash_history, ghi tự động từ 0043). */
export type CashAction = 'create' | 'edit' | 'hand' | 'receive' | 'delete'
export interface CashHistory {
  id: number; handover_id: string; branch_id: string; slip_no: string; action: CashAction
  changed_at: string; changed_by_name: string; reason: string
  before: Partial<CashHandover> | null; after: Partial<CashHandover> | null
}
/** true khi Supabase chưa có bảng lịch sử (chưa chạy 0043). */
export let cashHistoryMissing = false
export async function listCashHistory(branchId: string, from: string, to: string): Promise<CashHistory[]> {
  if (isDemo) return loadTable<CashHistory>('store_cash_history', () => []).filter((h) => h.branch_id === branchId && h.changed_at.slice(0, 10) >= from && h.changed_at.slice(0, 10) <= to).reverse()
  // từ 00:00 ngày đầu đến hết ngày cuối, giờ Việt Nam
  const { data, error } = await sb().from('store_cash_history').select('id,handover_id,branch_id,slip_no,action,changed_at,changed_by_name,reason,before,after')
    .eq('branch_id', branchId).gte('changed_at', `${from}T00:00:00+07:00`).lte('changed_at', `${to}T23:59:59.999+07:00`)
    .order('changed_at', { ascending: false }).order('id', { ascending: false })
  if (error && (error.code === 'PGRST205' || error.code === '42P01')) { cashHistoryMissing = true; return [] }
  if (error) throw error
  cashHistoryMissing = false
  return data as CashHistory[]
}

/** Quản lý vận hành xác nhận đã nhận tiền và ghi tiền đi đâu (nộp ngân hàng / tạm ứng bếp tổng). */
/** Thu ngân xác nhận đã bàn giao tiền của phiếu cho quản lý vận hành. */
export async function handOverSlip(id: string): Promise<void> {
  const patch = { status: 'handed' as const, handed_at: new Date().toISOString(), updated_at: new Date().toISOString() }
  if (isDemo) {
    const rows = loadTable<CashHandover>('store_cash_handovers', () => [])
    saveTable('store_cash_handovers', rows.map((x) => (x.id === id ? { ...x, ...patch } : x)))
    return
  }
  const { data: u } = await sb().auth.getUser()
  const { error } = await sb().from('store_cash_handovers').update({ ...patch, handed_by: u.user?.id ?? null }).eq('id', id)
  if (error) throw error
}

export async function receiveHandover(id: string, destination: 'bank' | 'advance', destNote: string): Promise<void> {
  const patch = { status: 'received' as const, destination, dest_note: destNote, received_at: new Date().toISOString(), updated_at: new Date().toISOString() }
  if (isDemo) {
    const rows = loadTable<CashHandover>('store_cash_handovers', () => [])
    saveTable('store_cash_handovers', rows.map((x) => (x.id === id ? { ...x, ...patch } : x)))
    return
  }
  const { data: u } = await sb().auth.getUser()
  const { error } = await sb().from('store_cash_handovers').update({ ...patch, received_by: u.user?.id ?? null }).eq('id', id)
  if (error) throw error
}

/* ---------- Đánh giá khách (từng đánh giá, gắn nhóm vấn đề). Migration 0040. ---------- */
export interface CustomerReview {
  id: string; branch_id: string; review_date: string; channel: string; stars: number
  customer: string; content: string; groups: string[]; issues: string[]; action: string; photos: string[]
}
export async function listCustomerReviews(branchId: string, from: string, to: string): Promise<CustomerReview[]> {
  if (isDemo) return loadTable<CustomerReview>('store_customer_reviews', () => []).filter((r) => (!branchId || r.branch_id === branchId) && r.review_date >= from && r.review_date <= to)
    .sort((a, b) => (a.review_date < b.review_date ? 1 : -1))
  const { data, error } = await branchEq(sb().from('store_customer_reviews').select('*').gte('review_date', from).lte('review_date', to), branchId)
    .order('review_date', { ascending: false }).order('created_at', { ascending: false })
  if (error) throw error
  return data as CustomerReview[]
}
export async function saveCustomerReview(r: Omit<CustomerReview, 'id'> & { id?: string }): Promise<void> {
  if (isDemo) {
    const rows = loadTable<CustomerReview>('store_customer_reviews', () => [])
    saveTable('store_customer_reviews', r.id ? rows.map((x) => (x.id === r.id ? { ...x, ...r, id: x.id } : x)) : [{ ...r, id: uid() }, ...rows])
    return
  }
  const { error } = r.id ? await sb().from('store_customer_reviews').update(r).eq('id', r.id) : await sb().from('store_customer_reviews').insert(r)
  if (error) throw error
}
export async function deleteCustomerReview(id: string): Promise<void> {
  if (isDemo) { saveTable('store_customer_reviews', loadTable<CustomerReview>('store_customer_reviews', () => []).filter((x) => x.id !== id)); return }
  const { error } = await sb().from('store_customer_reviews').delete().eq('id', id)
  if (error) throw error
}
