export type TxType = 'income' | 'expense'
export type Method = 'cash' | 'transfer' | 'company_order'
export type Group = 'revenue' | 'cogs' | 'payroll' | 'fixed' | 'other'

export const METHOD_LABEL: Record<Method, string> = {
  cash: 'Tiền mặt',
  transfer: 'Chuyển khoản',
  company_order: 'Lệnh chi công ty',
}
export const GROUP_LABEL: Record<Group, string> = {
  revenue: 'Thu từ bán hàng',
  cogs: 'Giá vốn / nguyên vật liệu',
  payroll: 'Lương nhân sự',
  fixed: 'Chi phí cố định',
  other: 'Chi phí khác',
}

/** Mục của báo cáo P&L; mỗi danh mục thuộc một mục (cột pl_section) */
export type PlSection = 'revenue' | 'other_income' | 'transfer' | 'deduct' | 'cogs_nvl' | 'cogs_supplies' | 'kitchen' | 'store' | 'office' | 'invest' | 'debt' | 'event' | 'other'
export const PL_SECTION_LABEL: Record<PlSection, string> = {
  revenue: 'Doanh thu bán hàng',
  other_income: 'Thu khác',
  transfer: 'Chuyển nội bộ, điều chuyển (không tính vào doanh thu, chi phí)',
  deduct: 'Giảm giá, hoa hồng nền tảng',
  cogs_nvl: 'Giá vốn: nguyên vật liệu',
  cogs_supplies: 'Giá vốn: vật tư tiêu hao',
  kitchen: 'Chi phí bếp, kho trung tâm',
  store: 'Chi phí vận hành cửa hàng',
  office: 'Chi phí vận hành văn phòng',
  invest: 'Đầu tư, sửa chữa',
  debt: 'Nợ, vay',
  event: 'Chi phí sự kiện (tính riêng)',
  other: 'Khác, chưa phân loại',
}

export interface Category {
  id: string
  name: string
  type: TxType
  grp: Group
  pl_section?: PlSection | ''
  code?: string | null
  sort: number
  is_active: boolean
}

export interface Tx {
  id: string
  branch_id: string
  tx_date: string
  type: TxType
  category_id: string | null
  amount: number
  method: Method
  note: string
  receipt_path: string | null
  source: 'manual' | 'import'
  external_key: string | null
  counterparty_account?: string | null // số tài khoản đối ứng (từ sao kê ngân hàng)
  counterparty_name?: string | null
  created_by: string
}

export type NewTx = Omit<Tx, 'id' | 'created_by'>

export interface Payment {
  branch_id: string
  pay_date: string
  method: string
  orders: number
  amount: number
}

export interface Sale {
  branch_id: string
  sale_date: string
  revenue: number // doanh thu Net như trên iPOS
  vat?: number // thuế VAT đầu ra (đã nằm trong doanh thu Net)
  orders: number
  // Các cột còn lại của báo cáo iPOS A02 (để phân tích sau này)
  guests?: number
  gross?: number
  discount?: number
  merchant_discount?: number
  marketing_fee?: number
  voucher?: number
  withholding_tax?: number
  vat_discount?: number
  commission?: number
}

/** Doanh thu theo nguồn đơn (báo cáo iPOS B03) */
export interface Channel {
  branch_id: string
  sale_date: string
  channel: string
  orders: number
  guests: number
  commission: number
  discount: number
  withholding_tax: number
  net: number
  gross: number
}

export interface ForecastItem {
  id?: string
  branch_id: string
  category_id: string | null
  kind: 'monthly' | 'cogs_pct'
  value: number
}

/** Doanh thu thực tế do cửa hàng khai (kèm ảnh app), giải trình và truy thu */
export interface Actual {
  id: string
  branch_id: string
  source: string
  date_from: string
  date_to: string
  amount: number
  photo_path: string | null
  explain: string
  explain_status: 'none' | 'explained' | 'approved'
  recovery: number
  recovery_status: 'pending' | 'collected'
}

export type DeductionKind = 'ads' | 'grab_loan' | 'fee' | 'other'
export const DEDUCTION_LABEL: Record<DeductionKind, string> = {
  ads: 'Chạy quảng cáo',
  grab_loan: 'Trả vay Grab',
  fee: 'Phí nền tảng khác',
  other: 'Khoản khác',
}
export const DEDUCTION_CATEGORY: Record<DeductionKind, string> = {
  ads: 'Chạy quảng cáo nền tảng',
  grab_loan: 'Trả vay Grab',
  fee: 'Phí nền tảng khác',
  other: 'Khoản nền tảng trừ khác',
}

/** Khoản nền tảng tự trừ khi chuyển tiền về; tự sinh một dòng chi phí ở Thu chi */
export interface Deduction {
  id: string
  branch_id: string
  date_from: string
  date_to: string
  kind: DeductionKind
  source: string
  amount: number
  note: string
}

export interface Holiday {
  hdate: string
  platform: string
  note: string
}

/** Tên danh mục kèm mã, ví dụ "CH05 · Ship hàng cho khách" */
export const catLabel = (c: Pick<Category, 'name' | 'code'>) => (c.code ? `${c.code} · ${c.name}` : c.name)

/** Một dòng phương thức trong ca: pos = số trên phiếu chốt ca, app = số gõ (két, app...), actual = thực tế của riêng ca này */
export interface ShiftLine { src: string; pos: number; app: number | null; actual: number | null; reason: string }
export interface CashItem { amount: number; note: string }
export interface CancelItem { bad_no: string; bad_amount: number; good_no: string; good_amount: number; reason: string }
export interface ShiftPhoto { label: string; path: string }
/** Số doanh thu trên một phiếu chốt ca iPOS. Net = gross - discount - commission; VAT nằm sẵn trong giá. */
export interface SlipSales { gross: number; discount: number; commission: number; vat: number; bills: number }
export interface ShiftSales { counter?: SlipSales; app?: SlipSales }
/** Bản cũ của một ca trước mỗi lần sửa. Bảng fin_shift_close_history. */
export interface ShiftHistory {
  id: number
  shift_id: string
  changed_at: string
  changed_by_name: string
  before: ShiftClose
}
/** Ca chốt ở cửa hàng (thay sổ bàn giao ca). Bảng fin_shift_closes. */
export interface ShiftClose {
  id: string
  branch_id: string
  close_date: string
  shift: 'morning' | 'evening'
  lines: ShiftLine[]
  sales: ShiftSales
  cash_count: number
  open_float: number
  expenses: CashItem[]
  other_income: CashItem[]
  cancels: CancelItem[]
  note: string
  photos: ShiftPhoto[]
  checked_at: string | null
  check_note: string
}
export interface ChannelRate { source: string; rate: number; effective_from: string }
