/**
 * Xử lý giao dịch đọc từ mail VietinBank eFAST (bảng bank_mail_tx) thành dữ liệu của web:
 *  - mail biến động số dư  → dòng thu chi (fin_transactions); đã có sẵn thì chỉ ghép, không tạo trùng
 *  - mail điện chờ duyệt / đã duyệt → lệnh chi (pay_orders): tạo mới, ghi mã lệnh, ghi ngày duyệt
 *  - mail trừ tiền khớp nội dung lệnh → lệnh chuyển sang Đã chi
 * Toàn bộ là hàm thuần (không gọi mạng) để kiểm thử được và build sang Apps Script
 * (npm run build:gas → apps-script/MEM_BANK_LOGIC.gs). Phân loại dùng đúng luật của trang Nhập sao kê.
 */
import { autoCategorize, partnerLookup, UNCLASSIFIED } from '../finance/autocat'
import { invoiceFromNote, plain } from '../payables/logic'
import type { Partner, PartnerAccount, PayOrder } from '../payables/logic'
import type { Category } from '../finance/types'

export interface MailRow {
  msg_id: string
  kind: 'balance' | 'order_pending' | 'order_approved'
  mail_at: string
  tx_time: string | null
  account_no: string | null
  amount: number
  balance: number | null
  counter_account: string | null
  counter_name: string | null
  remarks: string
  order_no: string | null
  auth_ok: boolean | null
  matched_tx_id: string | null
  processed_at?: string | null
}

export interface TxLite {
  id: string
  branch_id: string
  tx_date: string
  type: 'income' | 'expense'
  amount: number
  method: string
  note: string
  counterparty_account?: string | null
  counterparty_name?: string | null
}

export type OrderLite = PayOrder & { approved_at?: string | null; source?: string }

export interface NewTxRow {
  branch_id: string
  tx_date: string
  type: 'income' | 'expense'
  category_id: string | null
  amount: number
  method: 'transfer'
  note: string
  receipt_path: null
  source: 'import'
  external_key: string
  counterparty_account: string | null
  counterparty_name: string | null
  created_by: string
}

/** Ngày theo giờ Việt Nam (UTC+7) của một mốc thời gian ISO */
export function vnDate(iso: string): string {
  return new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString().slice(0, 10)
}

const dayDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86_400_000)
const alnum = (s: unknown) => plain(s).replace(/[^A-Z0-9]/g, '')
/**
 * Phần chữ của nội dung để so: bỏ mã ngân hàng ở đầu ("CT DI:940K…", "So GD: 940A…", "940C… 6336ICB…")
 * và ghi chú người dùng thêm sau dấu " | " trên web.
 */
const body = (s: unknown) => plain(String(s ?? '').split(' | ')[0]).replace(/^(CT (DI|DEN):\S+|SO GD( GOC)?:\s*\S+|(\d{3}[A-Z0-9]{13}\s+)+)\s*/, '').trim()

/** Hai nội dung cùng một giao dịch: trùng nhau, hoặc đoạn đầu (25 ký tự) của bên này nằm trong bên kia */
function sameText(a: string, b: string): boolean {
  const x = body(a), y = body(b)
  if (!x || !y) return false
  if (x === y) return true
  const k = 25
  return (x.length >= k && y.includes(x.slice(0, k))) || (y.length >= k && x.includes(y.slice(0, k)))
}

export interface BalancePlan {
  /** mail đã có dòng thu chi sẵn (nhập sao kê/nhập tay): chỉ ghi lại id để không tạo trùng */
  link: { msg_id: string; tx_id: string }[]
  /** mail chưa có trên web: tạo dòng thu chi mới (khoá chống trùng efast|msg_id) */
  create: { msg_id: string; row: NewTxRow }[]
  /** mail bỏ qua (không qua xác thực người gửi, sai tài khoản…) kèm lý do */
  skip: { msg_id: string; why: string }[]
}

/**
 * Lập kế hoạch cho các mail biến động số dư chưa xử lý.
 * Ghép với dòng có sẵn khi: chuyển khoản, cùng thu/chi, cùng số tiền, lệch ngày tối đa 1 ngày
 * (giao dịch sát nửa đêm sao kê ghi sang ngày sau), và cùng tài khoản đối ứng hoặc cùng nội dung.
 * Mỗi dòng có sẵn chỉ ghép một mail.
 */
export function planBalance(opts: {
  mails: MailRow[]
  txs: TxLite[]
  linkedTxIds: Set<string>
  companyBranchId: string
  createdBy: string
  companyAccount?: string
  cats: Category[]
  partners: Partner[]
  accounts: PartnerAccount[]
  orders: PayOrder[]
}): BalancePlan {
  const plan: BalancePlan = { link: [], create: [], skip: [] }
  const used = new Set(opts.linkedTxIds)
  const pending = opts.mails
    .filter((m) => m.kind === 'balance' && !m.matched_tx_id && m.tx_time)
    .sort((a, b) => a.tx_time!.localeCompare(b.tx_time!))
  for (const m of pending) {
    if (m.auth_ok === false) { plan.skip.push({ msg_id: m.msg_id, why: 'Gmail không xác thực được người gửi là vietinbank.vn' }); continue }
    if (opts.companyAccount && m.account_no && m.account_no !== opts.companyAccount) { plan.skip.push({ msg_id: m.msg_id, why: `Tài khoản ${m.account_no} không phải tài khoản công ty` }); continue }
    const type = m.amount >= 0 ? 'income' : 'expense'
    const amount = Math.abs(m.amount)
    const date = vnDate(m.tx_time!)
    const cands = opts.txs.filter((t) => !used.has(t.id) && t.method === 'transfer' && t.type === type && t.amount === amount && Math.abs(dayDiff(t.tx_date, date)) <= 1)
    const hit = cands.find((t) => sameText(t.note, m.remarks))
      ?? cands.find((t) => !!m.counter_account && t.counterparty_account === m.counter_account)
    if (hit) { used.add(hit.id); plan.link.push({ msg_id: m.msg_id, tx_id: hit.id }); continue }
    plan.create.push({
      msg_id: m.msg_id,
      row: {
        branch_id: opts.companyBranchId, tx_date: date, type, category_id: null, amount, method: 'transfer',
        note: m.remarks, receipt_path: null, source: 'import', external_key: `efast|${m.msg_id}`,
        counterparty_account: m.counter_account || null, counterparty_name: m.counter_name || null, created_by: opts.createdBy,
      },
    })
  }
  // Phân loại khoản chắc chắn bằng đúng luật lúc nhập sao kê; còn lại để "Chưa phân loại" cho người duyệt
  const rows = plan.create.map((c) => c.row)
  autoCategorize(rows, opts.cats, partnerLookup(opts.partners, opts.accounts, opts.orders))
  const unc = (t: 'income' | 'expense') => opts.cats.find((c) => c.type === t && c.name === UNCLASSIFIED[t])?.id ?? null
  for (const r of rows) if (!r.category_id) r.category_id = unc(r.type)
  return plan
}

export interface OrderPlan {
  /** tạo lệnh mới (mail báo lệnh mà web chưa có) */
  create: Omit<OrderLite, 'id'>[]
  /** sửa lệnh có sẵn: ghi mã lệnh, ngày duyệt, đã chi */
  update: { id: string; patch: Partial<OrderLite> }[]
  /** mail lệnh đã xử lý xong (đánh dấu processed_at) */
  done: string[]
}

/** Tên người nhận trong nội dung lệnh: "MEM NGON TTCPMH CHO CTY TNHH ABC THEO HD SO…" → "CTY TNHH ABC" */
export function recipientFromRemarks(remarks: string): string {
  const c = plain(remarks)
  const m = c.match(/\bCHO\s+(.+?)\s+(THEO|NGAY|HD|DDH)\b/) ?? c.match(/\bCHO\s+(.+)$/)
  return m ? m[1].trim() : ''
}

/**
 * Lập kế hoạch cho lệnh chi:
 *  1) mail chờ duyệt/đã duyệt: lệnh đã có mã trên web → ghi ngày duyệt; lệnh nhập tay chưa có mã nhưng cùng số tiền
 *     và cùng nội dung → điền mã; chưa có → tạo lệnh mới (số tài khoản lấy theo tên người nhận đã lưu, nếu chắc chắn).
 *  2) lệnh còn nợ mà có mail trừ tiền cùng số tiền, nội dung đúng bằng nội dung lệnh, từ ngày lệnh trở đi → Đã chi.
 */
export function planOrders(opts: {
  mails: MailRow[]
  orders: OrderLite[]
  accounts: PartnerAccount[]
  /** msg_id → id dòng thu chi của mail biến động (đã ghép hoặc vừa tạo) */
  txOfMail: Map<string, string>
}): OrderPlan {
  const plan: OrderPlan = { create: [], update: [], done: [] }
  const orders = opts.orders.map((o) => ({ ...o }))
  const touch = (o: OrderLite, patch: Partial<OrderLite>) => {
    Object.assign(o, patch)
    const cur = plan.update.find((u) => u.id === o.id)
    if (cur) Object.assign(cur.patch, patch)
    else plan.update.push({ id: o.id, patch: { ...patch } })
  }
  const byNo = new Map(orders.filter((o) => o.order_no).map((o) => [o.order_no!, o]))
  const created = new Map<string, Omit<OrderLite, 'id'>>()

  const orderMails = opts.mails
    .filter((m) => (m.kind === 'order_pending' || m.kind === 'order_approved') && !m.processed_at && m.order_no && m.auth_ok !== false)
    .sort((a, b) => a.mail_at.localeCompare(b.mail_at))
  for (const m of orderMails) {
    const approved = m.kind === 'order_approved'
    const no = m.order_no!
    let o: OrderLite | undefined = byNo.get(no)
    if (!o) {
      o = orders.find((x) => !x.order_no && x.status !== 'cancelled' && x.amount === m.amount && body(x.note) === body(m.remarks) && !plan.update.some((u) => u.id === x.id && u.patch.order_no))
      if (o) { touch(o, { order_no: no }); byNo.set(no, o) }
    }
    if (o) {
      if (approved && !o.approved_at) touch(o, { approved_at: m.mail_at })
    } else {
      const c = created.get(no)
      if (c) { if (approved && !c.approved_at) c.approved_at = m.mail_at }
      else {
        const supplier_raw = recipientFromRemarks(m.remarks)
        const key = alnum(supplier_raw)
        const accts = key.length >= 6 ? opts.accounts.filter((a) => alnum(a.seen_name) === key) : []
        const row: Omit<OrderLite, 'id'> = {
          order_no: no, account_no: accts.length === 1 ? accts[0].account_no : '', supplier_raw,
          invoice_no: invoiceFromNote(m.remarks), invoice_date: null, amount: m.amount, order_date: vnDate(m.mail_at),
          status: 'pending', paid_date: null, paid_tx_id: null, note: m.remarks.slice(0, 300),
          approved_at: approved ? m.mail_at : null, source: 'efast-mail',
        }
        created.set(no, row)
        plan.create.push(row)
      }
    }
    plan.done.push(m.msg_id)
  }

  // Đã chi: mail trừ tiền mà nội dung đúng bằng nội dung lệnh ("CT DI:<mã> " + nội dung lệnh)
  const debits = opts.mails
    .filter((m) => m.kind === 'balance' && m.amount < 0 && m.tx_time && opts.txOfMail.has(m.msg_id) && m.auth_ok !== false)
    .sort((a, b) => a.tx_time!.localeCompare(b.tx_time!))
  const usedTx = new Set(orders.map((o) => o.paid_tx_id).filter(Boolean) as string[])
  const open = [...orders.filter((o) => o.status === 'pending'), ...plan.create.filter((o) => o.status === 'pending')]
  for (const d of debits) {
    const txId = opts.txOfMail.get(d.msg_id)!
    if (usedTx.has(txId)) continue
    const date = vnDate(d.tx_time!)
    const o = open.find((x) => x.status === 'pending' && x.amount === -d.amount && body(x.note) !== '' && body(x.note) === body(d.remarks) && (!x.order_date || date >= x.order_date))
    if (!o) continue
    usedTx.add(txId)
    const patch: Partial<OrderLite> = { status: 'paid', paid_date: date, paid_tx_id: txId }
    if (!o.account_no && d.counter_account) patch.account_no = d.counter_account
    if (!o.supplier_raw && d.counter_name) patch.supplier_raw = d.counter_name
    if ('id' in o) touch(o as OrderLite, patch)
    else Object.assign(o, patch) // lệnh vừa tạo trong lượt này: ghi luôn trạng thái đã chi
  }
  return plan
}

/**
 * Kiểm tra chuỗi số dư: số dư mail trước + số tiền mail sau = số dư mail sau.
 * Trả về các mail mà ngay trước nó có khoảng hở (thiếu mail, cần đối chiếu sao kê).
 */
export function balanceGaps(mails: MailRow[]): { msg_id: string; tx_time: string; expected: number; got: number }[] {
  const xs = mails.filter((m) => m.kind === 'balance' && m.tx_time && m.balance != null)
    .sort((a, b) => a.tx_time!.localeCompare(b.tx_time!) || a.mail_at.localeCompare(b.mail_at))
  const out: { msg_id: string; tx_time: string; expected: number; got: number }[] = []
  for (let i = 1; i < xs.length; i++) {
    const exp = xs[i - 1].balance! + xs[i].amount
    if (exp !== xs[i].balance) out.push({ msg_id: xs[i].msg_id, tx_time: xs[i].tx_time!, expected: exp, got: xs[i].balance! })
  }
  return out
}
