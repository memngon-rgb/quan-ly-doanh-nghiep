import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useAuth } from '../../core/auth'
import { addDays, money, num, today, vnDate } from '../../core/format'
import { IconPlus } from '../../core/icons'
import { Empty, ErrorBox, Loading, Modal, MoneyInput, PageHead, errText, useAsync, useToast } from '../../core/ui'
import { listCategories, listTx } from '../finance/api'
import type { Category, Tx } from '../finance/types'
import { listOrders } from '../payables/api'
import type { PayOrder } from '../payables/logic'
import { addAdvance, addItem, cancelAdvance, deleteItem, listAdvances, listItems, updateAdvance } from './api'
import { buildRows, groupByPerson } from './logic'
import type { AdvRow } from './logic'

const STATE_TEXT = { open: 'Chưa quyết toán hết', settled: 'Đã quyết toán', over: 'Chi vượt, công ty trả thêm' }

export default function Advances() {
  const { can } = useAuth()
  const canEdit = can('payable.edit')
  const toast = useToast()
  const [dlg, setDlg] = useState<'new' | null>(null)
  const [itemsFor, setItemsFor] = useState<string | null>(null)
  const [editFor, setEditFor] = useState<AdvRow | null>(null)
  const [showDone, setShowDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })

  const d = useAsync(async () => {
    const [advs, items, cats] = await Promise.all([listAdvances(), listItems(), listCategories()])
    // Khoản chi gần đây trong sổ và phiếu đề nghị thanh toán, để gắn vào (người không xem được thì bỏ qua)
    let txs: Tx[] = []
    let orders: PayOrder[] = []
    try { txs = (await listTx('', addDays(today(), -240), today())).filter((t) => t.type === 'expense') } catch { txs = [] }
    try { orders = await listOrders() } catch { orders = [] }
    return { advs, items, cats, txs, orders }
  }, [])

  const rows = useMemo(() => (d.data ? buildRows(d.data.advs, d.data.items) : []), [d.data])
  const shown = rows.filter((r) => showDone || r.state !== 'settled')
  const openRows = rows.filter((r) => r.state === 'open')
  const groups = groupByPerson(shown)
  const people = groupByPerson(rows).map((g) => g.name)
  // Tài khoản ngân hàng nào đã từng được ghi tạm ứng cho ai, để lần sau tự điền đúng tên
  const personByAccount = useMemo(() => {
    const acct = new Map((d.data?.txs ?? []).map((t) => [t.id, t.counterparty_account]))
    const m = new Map<string, string>()
    for (const a of d.data?.advs ?? []) { const no = acct.get(a.tx_id ?? ''); if (no) m.set(no, a.person_name) }
    return m
  }, [d.data])
  const usedTx = useMemo(() => new Set((d.data?.advs ?? []).map((a) => a.tx_id).filter(Boolean) as string[]), [d.data])
  const freeTx = useMemo(() => (d.data?.txs ?? []).filter((t) => !usedTx.has(t.id)), [d.data, usedTx])
  const itemsRow = rows.find((r) => r.adv.id === itemsFor) ?? null

  async function run(fn: () => Promise<void>, ok: string) {
    setBusy(true)
    try { await fn(); toast(ok); d.reload() } catch (e) { toast(errText(e)) } finally { setBusy(false) }
  }

  return (
    <div className="stack">
      <PageHead title="Tạm ứng" sub="Gom theo người nhận tiền ứng, bấm vào tên để xem từng khoản. Sau đó liệt kê các khoản đã chi từ tiền ứng (hoặc gắn phiếu đề nghị thanh toán) để quyết toán. Tiền tạm ứng chưa quyết toán không tính vào chi phí." />
      {d.loading && !d.data ? <Loading /> : d.error || !d.data ? <ErrorBox error={d.error} retry={d.reload} /> : (
        <>
          <div className="mem-grid-4">
            <div className="mem-card"><div className="mem-caption">Khoản chưa quyết toán hết</div><div className="mem-kpi">{num(openRows.length)}</div></div>
            <div className="mem-card"><div className="mem-caption">Tiền còn phải quyết toán</div><div className="mem-kpi">{money(openRows.reduce((s, r) => s + r.left, 0))}</div></div>
          </div>
          <div className="mem-card stack">
            <div className="spread" style={{ flexWrap: 'wrap', gap: 10 }}>
              <label className="row" style={{ cursor: 'pointer' }}><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Hiện cả khoản đã quyết toán</label>
              {canEdit && <button className="mem-btn mem-btn-primary" onClick={() => setDlg('new')}><IconPlus /> Thêm khoản tạm ứng</button>}
            </div>
            {shown.length === 0 && <Empty title="Chưa có khoản tạm ứng nào cần quyết toán" hint={canEdit ? 'Bấm “Thêm khoản tạm ứng” để ghi một khoản.' : undefined} />}
          </div>
          {groups.map((g) => (
            <div className="mem-card stack" key={g.key}>
              <button type="button" className="spread" aria-expanded={open.has(g.key)} onClick={() => toggle(g.key)}
                style={{ flexWrap: 'wrap', gap: 12, background: 'none', border: 0, padding: 0, font: 'inherit', color: 'inherit', cursor: 'pointer', textAlign: 'left', width: '100%' }}>
                <span>
                  <b style={{ fontSize: 17 }}>{open.has(g.key) ? '▾' : '▸'} {g.name}</b>
                  <span className="mem-caption" style={{ display: 'block' }}>{num(g.rows.length)} lần ứng · tổng ứng {money(g.amount)} · đã chi {money(g.spent)}</span>
                </span>
                <span style={{ textAlign: 'right', marginLeft: 'auto' }}>
                  <span className="mem-caption" style={{ display: 'block' }}>{g.left < 0 ? 'Công ty trả thêm' : 'Còn phải quyết toán'}</span>
                  <span className="mem-kpi">{money(Math.abs(g.left))}</span>
                </span>
              </button>
              {open.has(g.key) && (
                <div className="table-wrap">
                  <table className="tbl">
                    <thead><tr><th>Ngày</th><th>Mục đích</th><th className="num">Số tiền ứng</th><th className="num">Đã chi</th><th className="num">Còn lại</th><th>Tình trạng</th><th /></tr></thead>
                    <tbody>
                      {g.rows.map((r) => (
                        <tr key={r.adv.id}>
                          <td>{vnDate(r.adv.advance_date)}</td>
                          <td>{r.adv.purpose || '—'}{r.adv.note && <div className="mem-caption">{r.adv.note}</div>}</td>
                          <td className="num">{money(r.adv.amount)}</td>
                          <td className="num">{money(r.spent)}</td>
                          <td className="num"><b>{money(r.left)}</b></td>
                          <td><span className={`mem-tag ${r.state === 'settled' ? 'mem-tag-success' : 'mem-tag-warning'}`}>{STATE_TEXT[r.state]}</span></td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <button className="mem-btn mem-btn-sm mem-btn-primary" onClick={() => setItemsFor(r.adv.id)}>{canEdit ? 'Liệt kê khoản chi' : 'Xem khoản chi'} ({r.items.length})</button>
                            {canEdit && <> <button className="mem-btn mem-btn-sm" onClick={() => setEditFor(r)}>Sửa</button>{' '}
                              <button className="mem-btn mem-btn-sm" disabled={busy} onClick={() => { if (confirm('Hủy khoản tạm ứng này?')) void run(() => cancelAdvance(r.adv.id), 'Đã hủy') }}>Hủy</button></>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
          {dlg === 'new' && <NewDialog freeTx={freeTx} people={people} personByAccount={personByAccount} onClose={() => setDlg(null)} onDone={() => { setDlg(null); d.reload() }} />}
          {editFor && <EditDialog row={editFor} people={people} onClose={() => setEditFor(null)} onDone={() => { setEditFor(null); d.reload() }} />}
          {itemsRow && <ItemsDialog row={itemsRow} cats={d.data.cats} orders={d.data.orders} usedOrders={new Set(d.data.items.map((i) => i.pay_order_id).filter(Boolean) as string[])} canEdit={canEdit} onClose={() => setItemsFor(null)} onChanged={d.reload} />}
        </>
      )}
    </div>
  )
}

function NewDialog({ freeTx, people, personByAccount, onClose, onDone }: { freeTx: Tx[]; people: string[]; personByAccount: Map<string, string>; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [f, setF] = useState({ person_name: '', advance_date: today(), purpose: '', note: '' })
  const [amount, setAmount] = useState(0)
  const [txId, setTxId] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!f.person_name.trim()) return toast('Hãy nhập tạm ứng cho ai.')
    if (amount <= 0) return toast('Hãy nhập số tiền ứng.')
    setBusy(true)
    try { await addAdvance({ ...f, person_name: f.person_name.trim(), purpose: f.purpose.trim(), note: f.note.trim(), amount, tx_id: txId || null }); toast('Đã ghi khoản tạm ứng'); onDone() }
    catch (er) { toast(errText(er)) } finally { setBusy(false) }
  }
  return (
    <Modal title="Thêm khoản tạm ứng" onClose={onClose}>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <label className="field"><span>Khoản chi trong Sổ thu chi (nếu có)</span>
          <select className="input" value={txId} onChange={(e) => { const t = freeTx.find((x) => x.id === e.target.value); setTxId(t?.id ?? ''); if (t) { setAmount(t.amount); setF((s) => ({ ...s, advance_date: t.tx_date, person_name: personByAccount.get(t.counterparty_account ?? '') ?? t.counterparty_name ?? s.person_name })) } }}>
            <option value="">Không gắn với khoản trong sổ</option>
            {freeTx.map((t) => <option key={t.id} value={t.id}>{vnDate(t.tx_date)} · {money(t.amount)} · {t.note.slice(0, 60)}</option>)}
          </select></label>
        <label className="field"><span>Tạm ứng cho ai</span><input className="input" list="adv-people" value={f.person_name} onChange={(e) => setF({ ...f, person_name: e.target.value })} />
          <datalist id="adv-people">{people.map((p) => <option key={p} value={p} />)}</datalist></label>
        <label className="field"><span>Số tiền ứng (đ)</span><MoneyInput value={amount} onChange={setAmount} /></label>
        <label className="field"><span>Ngày ứng</span><input className="input" type="date" value={f.advance_date} onChange={(e) => setF({ ...f, advance_date: e.target.value })} /></label>
        <label className="field"><span>Mục đích</span><input className="input" value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} /></label>
        <label className="field"><span>Ghi chú</span><input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="mem-btn" onClick={onClose}>Đóng</button>
          <button className="mem-btn mem-btn-primary" disabled={busy}>Lưu</button>
        </div>
      </form>
    </Modal>
  )
}

function EditDialog({ row, people, onClose, onDone }: { row: AdvRow; people: string[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [f, setF] = useState({ person_name: row.adv.person_name, advance_date: row.adv.advance_date, purpose: row.adv.purpose, note: row.adv.note })
  const [amount, setAmount] = useState(row.adv.amount)
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!f.person_name.trim() || amount <= 0) return toast('Hãy nhập tên và số tiền.')
    setBusy(true)
    try { await updateAdvance(row.adv.id, { ...f, person_name: f.person_name.trim(), amount }); toast('Đã cập nhật'); onDone() }
    catch (er) { toast(errText(er)) } finally { setBusy(false) }
  }
  return (
    <Modal title="Sửa khoản tạm ứng" onClose={onClose}>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <label className="field"><span>Tạm ứng cho ai</span><input className="input" list="adv-people" value={f.person_name} onChange={(e) => setF({ ...f, person_name: e.target.value })} />
          <datalist id="adv-people">{people.map((p) => <option key={p} value={p} />)}</datalist></label>
        <label className="field"><span>Số tiền ứng (đ)</span><MoneyInput value={amount} onChange={setAmount} /></label>
        <label className="field"><span>Ngày ứng</span><input className="input" type="date" value={f.advance_date} onChange={(e) => setF({ ...f, advance_date: e.target.value })} /></label>
        <label className="field"><span>Mục đích</span><input className="input" value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} /></label>
        <label className="field"><span>Ghi chú</span><input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="mem-btn" onClick={onClose}>Đóng</button>
          <button className="mem-btn mem-btn-primary" disabled={busy}>Lưu</button>
        </div>
      </form>
    </Modal>
  )
}

function ItemsDialog({ row, cats, orders, usedOrders, canEdit, onClose, onChanged }: { row: AdvRow; cats: Category[]; orders: PayOrder[]; usedOrders: Set<string>; canEdit: boolean; onClose: () => void; onChanged: () => void }) {
  const { branches } = useAuth()
  const toast = useToast()
  const expCats = useMemo(() => cats.filter((c) => c.type === 'expense' && c.is_active).sort((a, b) => (a.code ?? '').localeCompare(b.code ?? '')), [cats])
  const [f, setF] = useState({ spent_date: today(), description: '', category_id: '', branch_id: '', note: '' })
  const [amount, setAmount] = useState(Math.max(0, row.left))
  const [orderId, setOrderId] = useState('')
  const [busy, setBusy] = useState(false)
  const freeOrders = orders.filter((o) => o.status !== 'cancelled' && !usedOrders.has(o.id))

  function pickOrder(id: string) {
    setOrderId(id)
    const o = freeOrders.find((x) => x.id === id)
    if (o) { setAmount(o.amount); setF((s) => ({ ...s, spent_date: o.order_date ?? s.spent_date, description: `${o.supplier_raw} ${o.invoice_no}`.trim() })) }
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (amount <= 0) return toast('Hãy nhập số tiền đã chi.')
    if (!f.category_id) return toast('Hãy chọn danh mục chi phí.')
    setBusy(true)
    try {
      await addItem({ advance_id: row.adv.id, spent_date: f.spent_date, amount, description: f.description.trim(), category_id: f.category_id, branch_id: f.branch_id || null, pay_order_id: orderId || null, note: f.note.trim() })
      toast('Đã thêm khoản chi'); setOrderId(''); setF({ ...f, description: '', note: '' }); setAmount(Math.max(0, row.left - amount)); onChanged()
    } catch (er) { toast(errText(er)) } finally { setBusy(false) }
  }
  async function remove(id: string) {
    if (!confirm('Xóa khoản chi này?')) return
    try { await deleteItem(id); toast('Đã xóa'); onChanged() } catch (er) { toast(errText(er)) }
  }
  const catName = (id: string | null) => { const c = cats.find((x) => x.id === id); return c ? `${c.code ?? ''} ${c.name}`.trim() : '—' }

  return (
    <Modal title={`Khoản chi từ tiền ứng: ${row.adv.person_name} · ${money(row.adv.amount)}`} onClose={onClose} wide>
      <div className="stack">
        <div className="mem-caption">Ngày ứng {vnDate(row.adv.advance_date)} · đã chi {money(row.spent)} · còn lại <b>{money(row.left)}</b></div>
        {row.items.length === 0 ? <div className="mem-caption">Chưa có khoản chi nào.</div> : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>Ngày</th><th>Nội dung</th><th>Danh mục</th><th>Chi nhánh</th><th className="num">Số tiền</th>{canEdit && <th />}</tr></thead>
              <tbody>
                {row.items.map((i) => (
                  <tr key={i.id}>
                    <td>{vnDate(i.spent_date)}</td>
                    <td>{i.description || '—'}{i.pay_order_id && <div className="mem-caption">Có phiếu đề nghị thanh toán</div>}{i.note && <div className="mem-caption">{i.note}</div>}</td>
                    <td>{catName(i.category_id)}</td>
                    <td>{branches.find((b) => b.id === i.branch_id)?.name ?? 'Công ty'}</td>
                    <td className="num">{money(i.amount)}</td>
                    {canEdit && <td><button type="button" className="mem-btn mem-btn-sm" onClick={() => void remove(i.id)}>Xóa</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {canEdit && (
          <form className="stack" onSubmit={(e) => void submit(e)} style={{ borderTop: '1px solid var(--border, #e5e7e0)', paddingTop: 12 }}>
            <b>Thêm khoản đã chi</b>
            {freeOrders.length > 0 && (
              <label className="field"><span>Gắn phiếu đề nghị thanh toán (nếu có)</span>
                <select className="input" value={orderId} onChange={(e) => pickOrder(e.target.value)}>
                  <option value="">Không gắn phiếu</option>
                  {freeOrders.map((o) => <option key={o.id} value={o.id}>{o.order_date ? vnDate(o.order_date) : '—'} · {money(o.amount)} · {o.supplier_raw.slice(0, 40)} {o.invoice_no}</option>)}
                </select></label>
            )}
            <label className="field"><span>Nội dung chi</span><input className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
            <div className="row" style={{ gap: 10 }}>
              <label className="field" style={{ flex: 1 }}><span>Số tiền (đ)</span><MoneyInput value={amount} onChange={setAmount} /></label>
              <label className="field" style={{ flex: 1 }}><span>Ngày chi</span><input className="input" type="date" value={f.spent_date} onChange={(e) => setF({ ...f, spent_date: e.target.value })} /></label>
            </div>
            <div className="row" style={{ gap: 10 }}>
              <label className="field" style={{ flex: 1 }}><span>Danh mục chi phí</span>
                <select className="input" value={f.category_id} onChange={(e) => setF({ ...f, category_id: e.target.value })}>
                  <option value="">Chọn danh mục</option>{expCats.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}
                </select></label>
              <label className="field" style={{ flex: 1 }}><span>Chi nhánh</span>
                <select className="input" value={f.branch_id} onChange={(e) => setF({ ...f, branch_id: e.target.value })}>
                  <option value="">Công ty</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select></label>
            </div>
            <label className="field"><span>Ghi chú</span><input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="mem-btn" onClick={onClose}>Đóng</button>
              <button className="mem-btn mem-btn-primary" disabled={busy}>Thêm khoản chi</button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  )
}
