import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useAuth } from '../../core/auth'
import { addDays, money, num, today, vnDate } from '../../core/format'
import { IconPlus } from '../../core/icons'
import { Empty, ErrorBox, Loading, Modal, MoneyInput, PageHead, errText, useAsync, useToast } from '../../core/ui'
import { listTx } from '../finance/api'
import type { Tx } from '../finance/types'
import { addInvoice, addPayment, cancelInvoice, deletePayment, listInvoices, listPayments, updateInvoice } from './api'
import { buildRows, groupCustomers } from './logic'
import type { ArRow } from './logic'

const lateText = (n: number) => (n > 0 ? `Quá hạn ${n} ngày` : n === 0 ? 'Đến hạn hôm nay' : `Còn ${-n} ngày`)

export default function Receivables() {
  const { can, branches } = useAuth()
  const canEdit = can('receivable.edit')
  const toast = useToast()
  const [dlg, setDlg] = useState<'new' | null>(null)
  const [payFor, setPayFor] = useState<ArRow | null>(null)
  const [editFor, setEditFor] = useState<ArRow | null>(null)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)

  const d = useAsync(async () => {
    const [invoices, payments] = await Promise.all([listInvoices(), listPayments()])
    // Khoản thu chuyển khoản gần đây trong sổ, để gắn làm tiền khách trả (người không xem được sổ thì bỏ qua)
    let txs: Tx[] = []
    try { txs = (await listTx('', addDays(today(), -120), today())).filter((t) => t.type === 'income' && t.method === 'transfer') } catch { txs = [] }
    return { invoices, payments, txs }
  }, [])

  const rows = useMemo(() => (d.data ? buildRows(d.data.invoices, d.data.payments) : []), [d.data])
  const usedTx = useMemo(() => new Set((d.data?.payments ?? []).map((p) => p.tx_id).filter(Boolean) as string[]), [d.data])
  const freeTx = useMemo(() => (d.data?.txs ?? []).filter((t) => !usedTx.has(t.id)), [d.data, usedTx])
  const customers = useMemo(() => groupCustomers(rows).filter((c) => !q.trim() || `${c.name} ${c.phone} ${c.rows.map((r) => r.inv.order_no).join(' ')}`.toLowerCase().includes(q.trim().toLowerCase())), [rows, q])
  const owed = rows.reduce((s, r) => s + r.owed, 0)
  const overdue = rows.filter((r) => r.state === 'overdue')

  async function run(fn: () => Promise<void>, ok: string) {
    setBusy(true)
    try { await fn(); toast(ok); d.reload() } catch (e) { toast(errText(e)) } finally { setBusy(false) }
  }
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })

  return (
    <div className="stack">
      <PageHead title="Phải thu khách hàng" sub="Các đơn khách đặt chưa trả đủ: ai còn nợ, đơn nào, đã trả bao nhiêu, còn bao nhiêu. Đơn trên iPOS vẫn bấm đủ tiền theo ngày bán; công nợ ghi tại đây." />
      {d.loading && !d.data ? <Loading /> : d.error || !d.data ? <ErrorBox error={d.error} retry={d.reload} /> : (
        <>
          <div className="mem-grid-4">
            <div className="mem-card"><div className="mem-caption">Khách còn nợ</div><div className="mem-kpi">{num(groupCustomers(rows).length)}</div></div>
            <div className="mem-card"><div className="mem-caption">Tổng tiền còn phải thu</div><div className="mem-kpi">{money(owed)}</div></div>
            <div className="mem-card"><div className="mem-caption">Đơn quá hạn</div><div className="mem-kpi">{num(overdue.length)}</div><div className="mem-caption">{money(overdue.reduce((s, r) => s + r.owed, 0))}</div></div>
          </div>
          {overdue.length > 0 && (
            <div className="alert warn" role="alert">
              <div style={{ flex: 1 }}><span className="t">Cần thu hồi {money(overdue.reduce((s, r) => s + r.owed, 0))}.</span> {[...new Set(overdue.map((r) => r.inv.customer_name))].slice(0, 5).join(', ')} đã quá hạn thanh toán. Hạn mặc định là 7 ngày kể từ ngày đơn nếu bạn không đặt hạn riêng.</div>
            </div>
          )}
          <div className="mem-card stack">
            <div className="spread" style={{ flexWrap: 'wrap', gap: 10 }}>
              <input className="input" style={{ width: 240 }} placeholder="Tìm khách, số điện thoại, mã đơn..." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm" />
              {canEdit && <button className="mem-btn mem-btn-primary" onClick={() => setDlg('new')}><IconPlus /> Ghi nhận đơn còn nợ</button>}
            </div>
            {customers.length === 0 ? <Empty title="Không có khách nào còn nợ" hint={canEdit ? 'Khi có đơn khách chưa trả đủ, bấm “Ghi nhận đơn còn nợ”.' : undefined} /> : (
              <div className="table-wrap">
                <table className="tbl">
                  <thead><tr><th>Khách hàng</th><th className="num">Số đơn nợ</th><th>Tình trạng</th><th className="num">Còn nợ</th></tr></thead>
                  <tbody>
                    {customers.map((c) => [
                      <tr key={c.key} style={{ cursor: 'pointer' }} onClick={() => toggle(c.key)}>
                        <td><b>{c.name}</b>{c.phone && <div className="mem-caption">{c.phone}</div>}</td>
                        <td className="num">{c.rows.length}</td>
                        <td><span className={`mem-tag ${c.maxLate > 0 ? 'mem-tag-warning' : ''}`}>{lateText(c.maxLate)}</span></td>
                        <td className="num"><b>{money(c.owed)}</b></td>
                      </tr>,
                      open.has(c.key) && (
                        <tr key={`${c.key}-d`}><td colSpan={4} style={{ padding: 0, background: '#fafbf9' }}>
                          <table className="tbl" style={{ margin: 0 }}>
                            <thead><tr><th>Mã đơn</th><th>Ngày đơn</th><th>Chi nhánh</th><th className="num">Tổng đơn</th><th>Đã trả</th><th className="num">Còn nợ</th>{canEdit && <th />}</tr></thead>
                            <tbody>
                              {c.rows.map((r) => (
                                <tr key={r.inv.id}>
                                  <td>{r.inv.kind === 'contract' && <span className="mem-tag mem-tag-success">Hợp đồng {r.inv.contract_no}</span>} {r.inv.order_no || (r.inv.kind === 'contract' ? 'Chưa giao, chưa bấm bill' : '—')}{r.inv.note && <div className="mem-caption">{r.inv.note}</div>}</td>
                                  <td>{vnDate(r.inv.order_date)}{r.inv.delivery_date && <div className="mem-caption">Giao dự kiến {vnDate(r.inv.delivery_date)}</div>}{r.inv.due_date && <div className="mem-caption">Hẹn trả {vnDate(r.inv.due_date)}</div>}</td>
                                  <td>{branches.find((b) => b.id === r.inv.branch_id)?.name ?? '—'}</td>
                                  <td className="num">{money(r.inv.total)}</td>
                                  <td>{r.payments.length === 0 ? '—' : r.payments.map((p) => (
                                    <div key={p.id} className="mem-caption">{vnDate(p.paid_date)} · {money(p.amount)}{p.tx_id ? ' · khớp sổ' : ''}
                                      {canEdit && <> <button type="button" className="mem-btn mem-btn-sm" disabled={busy} onClick={() => { if (confirm('Xóa lần thanh toán này?')) void run(() => deletePayment(p.id), 'Đã xóa') }}>Xóa</button></>}</div>))}</td>
                                  <td className="num"><b>{money(r.owed)}</b></td>
                                  {canEdit && <td style={{ whiteSpace: 'nowrap' }}>
                                    <button className="mem-btn mem-btn-sm mem-btn-primary" onClick={() => setPayFor(r)}>Khách trả tiền</button>{' '}
                                    <button className="mem-btn mem-btn-sm" onClick={() => setEditFor(r)}>Sửa</button>{' '}
                                    <button className="mem-btn mem-btn-sm" disabled={busy} onClick={() => { if (confirm('Hủy đơn nợ này?')) void run(() => cancelInvoice(r.inv.id), 'Đã hủy') }}>Hủy</button>
                                  </td>}
                                </tr>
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
          {dlg === 'new' && <NewDialog freeTx={freeTx} onClose={() => setDlg(null)} onDone={() => { setDlg(null); d.reload() }} />}
          {editFor && <EditDialog row={editFor} onClose={() => setEditFor(null)} onDone={() => { setEditFor(null); d.reload() }} />}
          {payFor && <PayDialog row={payFor} freeTx={freeTx} onClose={() => setPayFor(null)} onDone={() => { setPayFor(null); d.reload() }} />}
        </>
      )}
    </div>
  )
}

function TxPick({ freeTx, value, onPick }: { freeTx: Tx[]; value: string; onPick: (t: Tx | null) => void }) {
  return (
    <select className="input" value={value} onChange={(e) => onPick(freeTx.find((t) => t.id === e.target.value) ?? null)} aria-label="Khoản thu trong sổ">
      <option value="">Không gắn với khoản trong sổ</option>
      {freeTx.map((t) => <option key={t.id} value={t.id}>{vnDate(t.tx_date)} · {money(t.amount)} · {t.note.slice(0, 60)}</option>)}
    </select>
  )
}

function NewDialog({ freeTx, onClose, onDone }: { freeTx: Tx[]; onClose: () => void; onDone: () => void }) {
  const { branches } = useAuth()
  const toast = useToast()
  const [f, setF] = useState({ customer_name: '', customer_phone: '', order_no: '', kind: 'order' as 'order' | 'contract', contract_no: '', delivery_date: '', order_date: today(), due_date: '', branch_id: '', total: 0, note: '' })
  const [dep, setDep] = useState(0)
  const [depDate, setDepDate] = useState(today())
  const [txId, setTxId] = useState('')
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!f.customer_name.trim()) return toast('Hãy nhập tên khách.')
    if (f.total <= 0) return toast('Hãy nhập tổng tiền của đơn.')
    if (dep > f.total) return toast('Tiền đã nhận không được lớn hơn tổng đơn.')
    setBusy(true)
    try {
      await addInvoice(
        { customer_name: f.customer_name.trim(), customer_phone: f.customer_phone.trim(), order_no: f.order_no.trim(), kind: f.kind, contract_no: f.contract_no.trim(), delivery_date: f.delivery_date || null, order_date: f.order_date, due_date: f.due_date || null, branch_id: f.branch_id || null, total: f.total, note: f.note.trim() },
        dep > 0 ? { amount: dep, paid_date: depDate, tx_id: txId || null, note: 'Cọc / trả lần 1' } : undefined,
      )
      toast('Đã ghi nhận đơn còn nợ')
      onDone()
    } catch (er) { toast(errText(er)) } finally { setBusy(false) }
  }

  return (
    <Modal title="Ghi nhận đơn còn nợ" onClose={onClose}>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <label className="field"><span>Loại</span>
          <select className="input" value={f.kind} onChange={(e) => set('kind', e.target.value as 'order' | 'contract')}>
            <option value="order">Đơn đã bấm bill, khách còn nợ</option>
            <option value="contract">Hợp đồng đặt trước, chưa giao hàng</option>
          </select></label>
        <label className="field"><span>Tên khách</span><input className="input" value={f.customer_name} onChange={(e) => set('customer_name', e.target.value)} /></label>
        {f.kind === 'contract' && <label className="field"><span>Số hợp đồng</span><input className="input" value={f.contract_no} onChange={(e) => set('contract_no', e.target.value)} /></label>}
        <label className="field"><span>Số điện thoại (không bắt buộc)</span><input className="input" value={f.customer_phone} onChange={(e) => set('customer_phone', e.target.value)} /></label>
        <label className="field"><span>{f.kind === 'contract' ? 'Mã đơn iPOS (điền sau khi bấm bill)' : 'Mã đơn trên iPOS'}</span><input className="input" value={f.order_no} onChange={(e) => set('order_no', e.target.value)} /></label>
        {f.kind === 'contract' && <label className="field"><span>Ngày giao hàng dự kiến (ngày bấm bill)</span><input className="input" type="date" value={f.delivery_date} onChange={(e) => set('delivery_date', e.target.value)} /></label>}
        <div className="row" style={{ gap: 10 }}>
          <label className="field" style={{ flex: 1 }}><span>{f.kind === 'contract' ? 'Ngày ký / nhận cọc' : 'Ngày đơn'}</span><input className="input" type="date" value={f.order_date} onChange={(e) => set('order_date', e.target.value)} /></label>
          <label className="field" style={{ flex: 1 }}><span>{f.kind === 'contract' ? 'Ngày dự kiến nhận tiền còn lại' : 'Hạn khách hẹn trả'}</span><input className="input" type="date" value={f.due_date} onChange={(e) => set('due_date', e.target.value)} /></label>
        </div>
        <label className="field"><span>Chi nhánh</span>
          <select className="input" value={f.branch_id} onChange={(e) => set('branch_id', e.target.value)}>
            <option value="">Chưa chọn</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select></label>
        <label className="field"><span>Tổng tiền đơn (đ)</span><MoneyInput value={f.total} onChange={(n) => set('total', n)} /></label>
        <label className="field"><span>Khách đã trả trước (đ), để trống nếu chưa</span><MoneyInput value={dep} onChange={setDep} /></label>
        {dep > 0 && (
          <>
            <label className="field"><span>Ngày nhận</span><input className="input" type="date" value={depDate} onChange={(e) => setDepDate(e.target.value)} /></label>
            <label className="field"><span>Khoản này trong Sổ thu chi</span>
              <TxPick freeTx={freeTx} value={txId} onPick={(t) => { setTxId(t?.id ?? ''); if (t) { setDepDate(t.tx_date); setDep(t.amount) } }} /></label>
          </>
        )}
        <div className="mem-caption">Còn nợ: <b>{money(Math.max(0, f.total - dep))}</b></div>
        <label className="field"><span>Ghi chú</span><input className="input" value={f.note} onChange={(e) => set('note', e.target.value)} /></label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="mem-btn" onClick={onClose}>Đóng</button>
          <button className="mem-btn mem-btn-primary" disabled={busy}>Lưu</button>
        </div>
      </form>
    </Modal>
  )
}

function PayDialog({ row, freeTx, onClose, onDone }: { row: ArRow; freeTx: Tx[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [amount, setAmount] = useState(row.owed)
  const [date, setDate] = useState(today())
  const [txId, setTxId] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (amount <= 0) return toast('Hãy nhập số tiền khách trả.')
    if (amount > row.owed) return toast('Số tiền lớn hơn phần còn nợ.')
    setBusy(true)
    try { await addPayment({ invoice_id: row.inv.id, amount, paid_date: date, tx_id: txId || null, note: '' }); toast('Đã ghi nhận khách trả tiền'); onDone() }
    catch (er) { toast(errText(er)) } finally { setBusy(false) }
  }
  return (
    <Modal title={`Khách trả tiền: ${row.inv.customer_name}`} onClose={onClose}>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <div className="mem-caption">Đơn {row.inv.order_no || '—'} · còn nợ {money(row.owed)}</div>
        <label className="field"><span>Khoản chuyển khoản trong sổ (nếu có)</span>
          <TxPick freeTx={freeTx} value={txId} onPick={(t) => { setTxId(t?.id ?? ''); if (t) { setDate(t.tx_date); setAmount(Math.min(t.amount, row.owed)) } }} /></label>
        <label className="field"><span>Số tiền (đ)</span><MoneyInput value={amount} onChange={setAmount} /></label>
        <label className="field"><span>Ngày nhận</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="mem-btn" onClick={onClose}>Đóng</button>
          <button className="mem-btn mem-btn-primary" disabled={busy}>Lưu</button>
        </div>
      </form>
    </Modal>
  )
}

function EditDialog({ row, onClose, onDone }: { row: ArRow; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [f, setF] = useState({ customer_name: row.inv.customer_name, customer_phone: row.inv.customer_phone, order_no: row.inv.order_no, due_date: row.inv.due_date ?? '', note: row.inv.note })
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!f.customer_name.trim()) return toast('Hãy nhập tên khách.')
    setBusy(true)
    try { await updateInvoice(row.inv.id, { ...f, customer_name: f.customer_name.trim(), due_date: f.due_date || null }); toast('Đã cập nhật'); onDone() }
    catch (er) { toast(errText(er)) } finally { setBusy(false) }
  }
  return (
    <Modal title="Sửa thông tin đơn nợ" onClose={onClose}>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <label className="field"><span>Tên khách</span><input className="input" value={f.customer_name} onChange={(e) => setF({ ...f, customer_name: e.target.value })} /></label>
        <label className="field"><span>Số điện thoại</span><input className="input" value={f.customer_phone} onChange={(e) => setF({ ...f, customer_phone: e.target.value })} /></label>
        <label className="field"><span>Mã đơn trên iPOS</span><input className="input" value={f.order_no} onChange={(e) => setF({ ...f, order_no: e.target.value })} /></label>
        <label className="field"><span>Hạn khách hẹn trả</span><input className="input" type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></label>
        <label className="field"><span>Ghi chú</span><input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="mem-btn" onClick={onClose}>Đóng</button>
          <button className="mem-btn mem-btn-primary" disabled={busy}>Lưu</button>
        </div>
      </form>
    </Modal>
  )
}
