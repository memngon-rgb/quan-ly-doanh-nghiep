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
const body = (s: unknown) => {
  const t = String(s ?? '').split(' | ')[0]
  if (t.trim() === 'null') return '' // mail lệnh thanh toán hoá đơn ghi chữ "null"
  return plain(t)
    .replace(/;\s*THOI GIAN GD:.*$/, '') // đuôi sao kê dán tay: "; thoi gian GD:02/12/2026 23:49:22"
    .replace(/^(CT (DI|DEN):\S+|SO GD( GOC)?:\s*\S+|(\d{3}[A-Z0-9]{13}\s+)+)\s*/, '').trim()
}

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
  /** mốc "bây giờ" (ms) để bỏ lệnh chờ duyệt quá hạn; mặc định Date.now() */
  now?: number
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
    // Nhiều lệnh cùng nội dung (đi lại lệnh): ưu tiên lệnh đã duyệt, rồi lệnh mới nhất
    const o = open
      .filter((x) => x.status === 'pending' && x.amount === -d.amount && body(x.note) !== '' && body(x.note) === body(d.remarks) && (!x.order_date || date >= x.order_date))
      .sort((a, b) => Number(!!b.approved_at) - Number(!!a.approved_at) || (b.order_date ?? '').localeCompare(a.order_date ?? ''))[0]
    if (!o) continue
    usedTx.add(txId)
    const patch: Partial<OrderLite> = { status: 'paid', paid_date: date, paid_tx_id: txId }
    if (!o.account_no && d.counter_account) patch.account_no = d.counter_account
    if (!o.supplier_raw && d.counter_name) patch.supplier_raw = d.counter_name
    if ('id' in o) touch(o as OrderLite, patch)
    else Object.assign(o, patch) // lệnh vừa tạo trong lượt này: ghi luôn trạng thái đã chi
  }

  // Lệnh không có nội dung (chi lương theo tệp "F…", thanh toán hoá đơn): ghép theo số tiền
  const pay = (o: OrderLite | Omit<OrderLite, 'id'>, ds: MailRow[]) => {
    ds.forEach((d) => usedTx.add(opts.txOfMail.get(d.msg_id)!))
    const patch: Partial<OrderLite> = { status: 'paid', paid_date: vnDate(ds[0].tx_time!), paid_tx_id: opts.txOfMail.get(ds[0].msg_id)! }
    if (ds.length === 1 && !o.account_no && ds[0].counter_account) patch.account_no = ds[0].counter_account
    if (ds.length === 1 && !o.supplier_raw && ds[0].counter_name) patch.supplier_raw = ds[0].counter_name
    if ('id' in o) touch(o as OrderLite, patch)
    else Object.assign(o, patch)
  }
  const free = () => debits.filter((d) => !usedTx.has(opts.txOfMail.get(d.msg_id)!))
  const inWindow = (o: { order_date: string | null }, d: MailRow) => {
    if (!o.order_date) return false
    const k = dayDiff(vnDate(d.tx_time!), o.order_date)
    return k >= 0 && k <= 7
  }
  const blank = open.filter((o) => o.status === 'pending' && body(o.note) === '')
  for (const o of blank) {
    if (o.status !== 'pending') continue
    // a) tệp chi lương: một chùm mail trừ tiền cùng giây, tổng đúng bằng số tiền lệnh
    const groups = new Map<string, MailRow[]>()
    free().filter((d) => inWindow(o, d)).forEach((d) => {
      const k = d.tx_time!.slice(0, 19)
      groups.set(k, [...(groups.get(k) ?? []), d])
    })
    const g = [...groups.values()].filter((ds) => ds.length > 1 && -ds.reduce((t, d) => t + d.amount, 0) === o.amount)
    if (g.length === 1) { pay(o, g[0]); continue }
    // b) một khoản trừ đúng số tiền, duy nhất cả hai phía (không đoán khi có nhiều ứng viên)
    const ds = free().filter((d) => -d.amount === o.amount && inWindow(o, d))
    const rivals = blank.filter((x) => x.status === 'pending' && x.amount === o.amount)
    if (ds.length === 1 && rivals.length === 1) pay(o, ds)
  }

  // Mail chờ duyệt đã quá 3 ngày mà không được duyệt, không thấy tiền đi: coi như huỷ trên eFAST, không tạo lệnh
  const han = vnDate(new Date((opts.now ?? Date.now()) - 3 * 86_400_000).toISOString())
  plan.create = plan.create.filter((o) => o.status === 'paid' || o.approved_at || (o.order_date ?? '') >= han)
  // Lệnh do mail tạo trước đây mà quá hạn vẫn chưa duyệt, chưa có tiền đi: đánh dấu huỷ để không treo "chờ chi"
  orders
    .filter((o) => o.source === 'efast-mail' && o.status === 'pending' && !o.approved_at && (o.order_date ?? '') < han)
    .forEach((o) => touch(o, { status: 'cancelled' }))
  return plan
}

/**
 * Kiểm tra chuỗi số dư: số dư mail trước + số tiền mail sau = số dư mail sau.
 * Trả về các mail mà ngay trước nó có khoảng hở (thiếu mail, cần đối chiếu sao kê).
 */
export function balanceGaps(mails: MailRow[]): { msg_id: string; tx_time: string; expected: number; got: number }[] {
  const xs = mails.filter((m) => m.kind === 'balance' && m.tx_time && m.balance != null)
    .sort((a, b) => a.tx_time!.localeCompare(b.tx_time!) || a.mail_at.localeCompare(b.mail_at))
  // Nhiều mail cùng một giây (chi lương theo tệp) không có thứ tự chắc chắn: xếp lại theo chuỗi số dư
  for (let i = 1; i < xs.length; i++) {
    const t = xs[i].tx_time
    let j = i
    while (j + 1 < xs.length && xs[j + 1].tx_time === t) j++
    if (j === i) continue
    for (let k = i; k <= j; k++) {
      const want = xs[k - 1].balance!
      const n = xs.slice(k, j + 1).findIndex((x) => want + x.amount === x.balance)
      if (n > 0) [xs[k], xs[k + n]] = [xs[k + n], xs[k]]
    }
    i = j
  }
  const out: { msg_id: string; tx_time: string; expected: number; got: number }[] = []
  for (let i = 1; i < xs.length; i++) {
    const exp = xs[i - 1].balance! + xs[i].amount
    if (exp !== xs[i].balance) out.push({ msg_id: xs[i].msg_id, tx_time: xs[i].tx_time!, expected: exp, got: xs[i].balance! })
  }
  return out
}
