import { useEffect, useMemo, useState } from 'react'
import { exportXlsx } from '../../core/excel'
import { money, today, vnDate } from '../../core/format'
import { IconDownload } from '../../core/icons'
import { Empty, ErrorBox, Loading, MoneyInput, useAsync } from '../../core/ui'
import { agingRows, buildPlan, overdue, weeklyAvg, PRIORITY_LABEL } from './aging'
import type { PayData } from './DebtTab'
import { latestBalances, listLinks, listTerms } from './inventory'

const KEY = 'mem-pay-plan'
interface Saved { cash: number; weekly: number | null; weeks: number }
const load = (): Saved => {
  try { return { cash: 0, weekly: null, weeks: 4, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return { cash: 0, weekly: null, weeks: 4 } }
}
const short = (s: string) => vnDate(s).slice(0, 5)

/** Lịch trả NCC theo tuần: chia tiền có được vào các khoản quá hạn và sắp đến hạn (ước tính từ số Inventory). */
export default function PlanTab({ data }: { data: PayData }) {
  const [opt, setOpt] = useState<Saved>(load)
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(opt)) }, [opt])
  const d = useAsync(async () => {
    const [balances, links, terms] = await Promise.all([latestBalances(), listLinks(), listTerms()])
    return { balances, links, terms }
  }, [])

  const now = today()
  // Bình quân 8 tuần: tiền đã trả cho NCC hàng hóa (theo sổ ngân hàng) và tiền về
  const hist = useMemo(() => {
    const supplierIds = new Set(data.partners.filter((p) => p.kind === 'supplier').map((p) => p.id))
    const supplierAcc = new Set(data.accounts.filter((a) => supplierIds.has(a.partner_id)).map((a) => a.account_no))
    const exp = data.txs.filter((t) => t.type === 'expense' && t.counterparty_account && supplierAcc.has(t.counterparty_account))
    const paidOrders = data.orders.filter((o) => o.status === 'paid' && o.paid_date && supplierAcc.has(o.account_no))
    const fromTx = weeklyAvg(exp.map((t) => ({ date: t.tx_date, amount: t.amount })), now, 8)
    const fromOrders = weeklyAvg(paidOrders.map((o) => ({ date: o.paid_date!, amount: o.amount })), now, 8)
    const inflow = weeklyAvg(data.txs.filter((t) => t.type === 'income').map((t) => ({ date: t.tx_date, amount: t.amount })), now, 8)
    return { paid: Math.max(fromTx, fromOrders), inflow }
  }, [data, now])
  const weekly = opt.weekly ?? hist.paid

  if (d.loading && !d.data) return <Loading />
  if (d.error || !d.data) return <ErrorBox error={d.error} retry={d.reload} />
  const balances = d.data.balances ?? []
  if (!balances.length) return <div className="mem-card"><Empty title="Chưa có số công nợ từ Inventory" hint="Nhập file công nợ ở tab “Còn nợ” trước, lịch trả tính từ số đó." /></div>

  const rows = agingRows(balances, d.data.terms, d.data.links, data.accounts, data.orders)
  const plan = buildPlan(rows, now, { cash: opt.cash, weekly, weeks: opt.weeks })
  const debt = rows.reduce((s, a) => s + a.now, 0)
  const late = rows.reduce((s, a) => s + overdue(a, now).amount, 0)
  const end = plan[plan.length - 1]
  const dueAll = plan.reduce((s, w) => s + w.paid, 0) + (end?.unpaid ?? 0)
  const paidAll = plan.reduce((s, w) => s + w.paid, 0)

  // Lệnh đang chờ duyệt theo NCC: phần lịch trả đã có lệnh thì không cần lên lệnh mới
  const codeOfPartner = new Map(d.data.links.map((l) => [l.partner_id, l.code]))
  const codeOfAcc = new Map(data.accounts.map((a) => [a.account_no, codeOfPartner.get(a.partner_id)]))
  const pending = new Map<string, number>()
  for (const o of data.orders) {
    const c = o.status === 'pending' ? codeOfAcc.get(o.account_no) : undefined
    if (c) pending.set(c, (pending.get(c) ?? 0) + o.amount)
  }
  const left = new Map(pending)
  const lines = plan.map((w) => w.lines.map((l) => {
    const has = Math.min(l.amount, left.get(l.code) ?? 0)
    left.set(l.code, (left.get(l.code) ?? 0) - has)
    return { ...l, ordered: has }
  }))
  const guessed = rows.some((a) => a.guessedPeriod)

  function exportPlan() {
    const head = ['Tuần', 'Nhà cung cấp', 'Loại', 'Ưu tiên', 'Số tiền trả', 'Đã có lệnh chờ duyệt', 'Cần lên lệnh']
    const body = plan.flatMap((w, i) => lines[i].map((l) => [`${short(w.from)}–${short(w.to)}`, l.name, l.late ? 'Quá hạn' : 'Đến hạn trong tuần', PRIORITY_LABEL[l.priority], l.amount, l.ordered, l.amount - l.ordered]))
    void exportXlsx(`lich-tra-ncc-${now}`, head, body)
  }

  return (
    <div className="stack">
      <div className="mem-card stack">
        <div className="form-grid">
          <div className="field"><label htmlFor="pl-c">Tiền có sẵn để trả NCC hôm nay</label><MoneyInput id="pl-c" value={opt.cash} onChange={(v) => setOpt({ ...opt, cash: v })} /></div>
          <div className="field"><label htmlFor="pl-w">Dành trả NCC mỗi tuần</label><MoneyInput id="pl-w" value={weekly} onChange={(v) => setOpt({ ...opt, weekly: v })} />
            <span className="mem-caption">8 tuần qua: đã trả NCC TB {money(hist.paid)}/tuần · tiền về TB {money(hist.inflow)}/tuần
              {opt.weekly !== null && <> · <button className="mem-btn mem-btn-sm" onClick={() => setOpt({ ...opt, weekly: null })}>Dùng số TB</button></>}</span></div>
          <div className="field"><label htmlFor="pl-n">Số tuần</label>
            <select id="pl-n" className="input" value={opt.weeks} onChange={(e) => setOpt({ ...opt, weeks: Number(e.target.value) })}>
              {[2, 4, 6, 8].map((n) => <option key={n} value={n}>{n} tuần</option>)}
            </select></div>
        </div>
      </div>

      <div className="mem-grid-4">
        <div className="mem-card"><div className="mem-caption">Còn nợ hiện tại</div><div className="mem-kpi">{money(debt)}</div></div>
        <div className="mem-card"><div className="mem-caption">Đã quá hạn (ước tính)</div><div className="mem-kpi">{money(late)}</div></div>
        <div className="mem-card"><div className="mem-caption">Đến hạn tới hết {short(end.to)}</div><div className="mem-kpi">{money(dueAll)}</div><div className="mem-caption">Trả được {money(paidAll)}</div></div>
        <div className="mem-card"><div className="mem-caption">Thiếu đến hết {short(end.to)}</div><div className="mem-kpi" style={end.unpaid ? { color: 'var(--mem-danger)' } : undefined}>{money(end.unpaid)}</div>
          {end.unpaid > 0 && <div className="mem-caption">Cần thêm ~{money(Math.ceil(end.unpaid / plan.length))}/tuần</div>}</div>
      </div>

      <div className="spread" style={{ flexWrap: 'wrap', gap: 8 }}>
        <span className="mem-caption">
          Trả khoản quá hạn trước, rồi khoản đến hạn trong tuần; cùng nhóm thì NCC “Ưu tiên” trước. Tiền dư tuần này dồn sang tuần sau.
          Số đến hạn là ước tính từ số Inventory chốt {vnDate(balances[0].as_of)}{guessed ? ', kỳ chưa có ngày đầu kỳ nên đang tạm tính từ đầu tháng' : ''}; chưa tính hàng nhập sau ngày chốt.
        </span>
        <button className="mem-btn mem-btn-sm" onClick={exportPlan}><IconDownload /> Xuất Excel</button>
      </div>

      {plan.map((w, i) => (
        <div key={w.from} className="mem-card stack">
          <div className="spread" style={{ flexWrap: 'wrap', gap: 8 }}>
            <b>Tuần {i + 1} · {short(w.from)}–{short(w.to)}</b>
            <span className="mem-caption">Có {money(w.budget)} · trả {money(w.paid)}{w.budget > w.paid && <> · dư {money(w.budget - w.paid)}</>}
              {w.unpaid > 0 && <> · <span className="mem-tag mem-tag-danger">Chưa trả được {money(w.unpaid)}</span></>}</span>
          </div>
          {lines[i].length === 0 ? <span className="mem-caption">{w.budget > 0 ? 'Không có khoản nào đến hạn.' : 'Chưa có tiền để trả.'}</span> : (
            <div className="table-wrap">
              <table className="tbl">
                <thead><tr><th>Nhà cung cấp</th><th>Lý do</th><th className="num">Trả</th><th className="num">Đã có lệnh</th><th className="num">Cần lên lệnh</th></tr></thead>
                <tbody>
                  {lines[i].map((l) => (
                    <tr key={`${l.code}|${l.late}`}>
                      <td>{l.name}{l.priority !== 2 && <> <span className={`mem-tag ${l.priority === 1 ? 'mem-tag-success' : 'mem-tag-neutral'}`}>{PRIORITY_LABEL[l.priority]}</span></>}</td>
                      <td>{l.late ? <span className="mem-tag mem-tag-warning">Quá hạn</span> : 'Đến hạn trong tuần'}</td>
                      <td className="num"><b>{money(l.amount)}</b></td>
                      <td className="num">{l.ordered ? money(l.ordered) : '—'}</td>
                      <td className="num">{l.amount - l.ordered > 0 ? money(l.amount - l.ordered) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
