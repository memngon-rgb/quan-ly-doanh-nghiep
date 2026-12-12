import { useMemo, useState } from 'react'
import { useAuth } from '../../core/auth'
import { exportXlsx } from '../../core/excel'
import { money, num, vnDate } from '../../core/format'
import { BranchSelect } from '../../core/BranchSelect'
import { DateRangePicker, useDateRange } from '../../core/DateRange'
import { IconDownload } from '../../core/icons'
import { Empty, ErrorBox, Loading, PageHead, useAsync } from '../../core/ui'
import { listAccounts, listPartners } from '../payables/api'
import { listCategories, listTx } from './api'
import { catLabel, type Tx, type TxType } from './types'

interface Group { key: string; name: string; account: string; partner: string; total: number; count: number; last: string; txs: Tx[] }

/** BÁO CÁO THEO NGƯỜI NHẬN / NGƯỜI GỬI: chi cho ai, thu từ ai, theo sao kê ngân hàng. */
export default function Counterparties() {
  const { branchId } = useAuth()
  const [range, setRange] = useDateRange()
  const [type, setType] = useState<TxType>('expense')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Set<string>>(new Set())

  const d = useAsync(async () => {
    const [tx, cats] = await Promise.all([listTx(branchId, range.from, range.to), listCategories()])
    // Nhà cung cấp đã lưu theo số tài khoản (không bắt buộc)
    let byAcct = new Map<string, string>()
    try {
      const [partners, accounts] = await Promise.all([listPartners(), listAccounts()])
      const nm = new Map(partners.map((p) => [p.id, p.name]))
      byAcct = new Map(accounts.map((a) => [a.account_no, nm.get(a.partner_id) ?? '']))
    } catch { /* người không có quyền xem công nợ thì bỏ qua */ }
    return { tx, cats, byAcct }
  }, [branchId, range.from, range.to])

  const catName = useMemo(() => new Map((d.data?.cats ?? []).map((c) => [c.id, catLabel(c)])), [d.data])

  const { groups, noInfo } = useMemo(() => {
    const m = new Map<string, Group>()
    const none: Tx[] = []
    for (const t of d.data?.tx ?? []) {
      if (t.type !== type) continue
      if (!t.counterparty_account && !t.counterparty_name) { none.push(t); continue }
      const key = t.counterparty_account || (t.counterparty_name ?? '')
      const g = m.get(key) ?? { key, name: '', account: t.counterparty_account ?? '', partner: d.data?.byAcct.get(t.counterparty_account ?? '') ?? '', total: 0, count: 0, last: '', txs: [] }
      if (!g.name && t.counterparty_name) g.name = t.counterparty_name
      g.total += t.amount; g.count += 1; g.txs.push(t)
      if (t.tx_date > g.last) g.last = t.tx_date
      m.set(key, g)
    }
    const kw = q.trim().toLowerCase()
    const list = [...m.values()].filter((g) => !kw || `${g.name} ${g.account} ${g.partner}`.toLowerCase().includes(kw)).sort((a, b) => b.total - a.total)
    return { groups: list, noInfo: none }
  }, [d.data, type, q])

  const total = groups.reduce((s, g) => s + g.total, 0)
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const label = type === 'expense' ? 'Người nhận' : 'Người gửi'

  return (
    <div className="stack">
      <PageHead
        controls={<><DateRangePicker value={range} onChange={setRange} /><BranchSelect /></>}
        eyebrow="Tài chính"
        title={type === 'expense' ? 'Chi theo người nhận' : 'Thu theo người gửi'}
        sub="Gom các khoản chuyển khoản theo tài khoản đối ứng trên sao kê ngân hàng: đã chi cho ai, thu từ ai, bao nhiêu. Tiền mặt không có thông tin người nhận nên tính riêng."
        right={<button className="mem-btn" disabled={!groups.length} onClick={() => void exportXlsx(`theo-nguoi-${type}-${range.from}_${range.to}`, [label, 'Số tài khoản', 'Nhà cung cấp đã lưu', 'Số giao dịch', 'Tổng tiền', 'Lần gần nhất'], groups.map((g) => [g.name, g.account, g.partner, g.count, g.total, vnDate(g.last)]))}><IconDownload /> Xuất Excel</button>}
      />
      {d.loading && !d.data ? <Loading /> : d.error || !d.data ? <ErrorBox error={d.error} retry={d.reload} /> : (
        <div className="mem-card stack">
          <div className="row">
            <select className="input" style={{ width: 'auto' }} value={type} onChange={(e) => setType(e.target.value as TxType)} aria-label="Chi hoặc thu">
              <option value="expense">Chi cho ai</option><option value="income">Thu từ ai</option>
            </select>
            <input className="input" style={{ flex: 1, minWidth: 160 }} placeholder="Tìm tên hoặc số tài khoản..." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm" />
          </div>
          <div className="mem-grid-3">
            <div><div className="mem-caption">{label} khác nhau</div><div className="mem-kpi">{num(groups.length)}</div></div>
            <div><div className="mem-caption">Tổng {type === 'expense' ? 'chi' : 'thu'} có thông tin</div><div className="mem-kpi">{money(total)}</div></div>
            <div><div className="mem-caption">Chưa có thông tin {label.toLowerCase()}</div><div className="mem-kpi">{money(noInfo.reduce((s, t) => s + t.amount, 0))}</div><div className="mem-caption">{num(noInfo.length)} khoản (tiền mặt, phí, tự động từ Đối soát)</div></div>
          </div>
          {groups.length === 0 ? <Empty title="Không có khoản nào trong khoảng này" hint="Hãy nhập sao kê ngân hàng để có thông tin tài khoản đối ứng." /> : (
            <div className="table-wrap">
              <table className="tbl">
                <thead><tr><th>{label}</th><th className="num">Số giao dịch</th><th>Lần gần nhất</th><th className="num">Tổng tiền</th></tr></thead>
                <tbody>
                  {groups.map((g) => [
                    <tr key={g.key} style={{ cursor: 'pointer' }} onClick={() => toggle(g.key)}>
                      <td><b>{g.partner || g.name || g.account}</b><div className="mem-caption">{g.partner && g.name ? `${g.name} · ` : ''}{g.account}</div></td>
                      <td className="num">{g.count}</td>
                      <td>{vnDate(g.last)}</td>
                      <td className="num"><b>{money(g.total)}</b></td>
                    </tr>,
                    open.has(g.key) && (
                      <tr key={`${g.key}-d`}><td colSpan={4} style={{ padding: 0, background: '#fafbf9' }}>
                        <table className="tbl" style={{ margin: 0 }}>
                          <thead><tr><th>Ngày</th><th>Danh mục</th><th>Ghi chú</th><th className="num">Số tiền</th></tr></thead>
                          <tbody>
                            {[...g.txs].sort((a, b) => b.tx_date.localeCompare(a.tx_date)).map((t) => (
                              <tr key={t.id}><td>{vnDate(t.tx_date)}</td><td>{catName.get(t.category_id ?? '') ?? '—'}</td><td>{t.note || '—'}</td><td className="num">{money(t.amount)}</td></tr>
                            ))}
                          </tbody>
                        </table>
                      </td></tr>
                    ),
                  ])}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
