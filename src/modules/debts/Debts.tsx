import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useAuth } from '../../core/auth'
import { addDays, money, today, vnDate } from '../../core/format'
import { IconPlus } from '../../core/icons'
import { Empty, ErrorBox, Loading, Modal, MoneyInput, PageHead, errText, useAsync, useToast } from '../../core/ui'
import { listTx } from '../finance/api'
import type { Tx } from '../finance/types'
import { listAccounts, listOrders } from '../payables/api'
import { agingRows, dueBy, overdue } from '../payables/aging'
import { latestBalances, listLinks, listTerms, totalDebt } from '../payables/inventory'
import { addEntry, deleteEntry, listDebts, listEntries, saveDebt } from './api'
import { ENTRY_LABEL, GROUP_LABEL, SCHEDULE_LABEL, buildRow } from './logic'
import type { Debt, DebtGroup, DebtRow, EntryKind, Schedule } from './logic'

export default function Debts() {
  const { can } = useAuth()
  const canEdit = can('debt.edit')
  const [openId, setOpenId] = useState<string | null>(null)
  const [editing, setEditing] = useState<Debt | 'new' | null>(null)

  const d = useAsync(async () => {
    const [debts, entries] = await Promise.all([listDebts(), listEntries()])
    // Người không xem được Công nợ NCC hoặc Sổ thu chi thì bỏ qua phần đó
    let pending = 0, pendingCount = 0
    let txs: Tx[] = []
    let orders: Awaited<ReturnType<typeof listOrders>> = []
    try { orders = await listOrders(); const o = orders.filter((x) => x.status === 'pending'); pending = o.reduce((s, x) => s + Number(x.amount), 0); pendingCount = o.length } catch { pendingCount = -1 }
    try { txs = (await listTx('', addDays(today(), -120), today())).filter((t) => t.type === 'expense') } catch { txs = [] }
    let ivt: { total: number; asOf: string; overdue: number; due30: number } | null = null
    try {
      const b = await latestBalances()
      if (b?.length) {
        // Quá hạn và đến hạn 30 ngày ước tính theo hạn trả từng NCC (xem payables/aging.ts)
        const [terms, links, accounts] = await Promise.all([listTerms(), listLinks().catch(() => []), listAccounts().catch(() => [])])
        const rows = agingRows(b, terms, links, accounts, orders)
        const t = today()
        const od = rows.reduce((s, a) => s + overdue(a, t).amount, 0)
        const total = rows.reduce((s, a) => s + a.now, 0)
        ivt = { total: rows.length ? total : totalDebt(b), asOf: b[0].as_of, overdue: od, due30: rows.reduce((s, a) => s + dueBy(a, addDays(t, 30)), 0) - od }
      }
    } catch { ivt = null }
    return { debts, entries, pending, pendingCount, txs, ivt }
  }, [])

  const rows = useMemo(() => (d.data ? d.data.debts.filter((x) => x.status === 'open').map((x) => {
    const ivt = d.data!.ivt
    const row = buildRow(x, d.data!.entries, today())
    // Khoản nợ hàng hóa theo Inventory: lấy số của lần nhập mới nhất thay cho số ghi tay
    return x.source === 'inventory' && ivt ? { ...row, balance: ivt.total, overdue: ivt.overdue, due30: ivt.due30, hasData: true, debt: { ...x, note: `Theo Inventory, chốt ${vnDate(ivt.asOf)}` } } : row
  }) : []), [d.data])
  const total = (f: (r: DebtRow) => number) => rows.reduce((s, r) => s + f(r), 0)
  const current = rows.find((r) => r.debt.id === openId) ?? null
  const groups = (Object.keys(GROUP_LABEL) as DebtGroup[]).map((g) => ({ g, rows: rows.filter((r) => r.debt.grp === g).sort((a, b) => b.balance - a.balance) })).filter((x) => x.rows.length)
  const missing = rows.filter((r) => !r.hasData).map((r) => r.debt.name)
  const usedTx = new Set((d.data?.entries ?? []).map((e) => e.tx_id).filter(Boolean) as string[])

  return (
    <div className="stack">
      <PageHead title="Tổng nợ" sub="Còn nợ bằng số chốt ban đầu, cộng phát sinh thêm, trừ đã trả. Bấm vào một khoản để xem lịch sử và ghi đã trả." />
      {d.loading && !d.data ? <Loading /> : d.error || !d.data ? <ErrorBox error={d.error} retry={d.reload} /> : (
        <>
          <div className="mem-grid-4">
            <div className="mem-card"><div className="mem-caption">Còn nợ</div><div className="mem-kpi">{money(total((r) => Math.max(0, r.balance)))}</div></div>
            <div className="mem-card"><div className="mem-caption">Đang quá hạn</div><div className="mem-kpi">{money(total((r) => r.overdue))}</div></div>
            <div className="mem-card"><div className="mem-caption">Đến hạn trong 30 ngày</div><div className="mem-kpi">{money(total((r) => r.due30))}</div></div>
          </div>
          {(missing.length > 0 || d.data.pendingCount > 0) && (
            <div className="mem-card stack">
              {missing.length > 0 && <div><b>Chưa có số, nên chưa cộng vào tổng:</b> {missing.join(', ')}.</div>}
              {d.data.pendingCount > 0 && <div><b>Lệnh đang chờ chi:</b> {d.data.pendingCount} lệnh, {money(d.data.pending)}. Đây là bước trả nợ nên không cộng thêm vào tổng; nợ tính theo các khoản bên dưới.</div>}
            </div>
          )}
          <div className="mem-card stack">
            <div className="spread" style={{ flexWrap: 'wrap', gap: 10 }}>
              <b>Các khoản nợ</b>
              {canEdit && <button className="mem-btn mem-btn-primary" onClick={() => setEditing('new')}><IconPlus /> Thêm khoản nợ</button>}
            </div>
            {rows.length === 0 && <Empty title="Chưa có khoản nợ nào" hint={canEdit ? 'Bấm “Thêm khoản nợ” để ghi một khoản.' : undefined} />}
            {groups.map(({ g, rows: list }) => (
              <div key={g} className="stack">
                <div className="spread"><span className="mem-caption">{GROUP_LABEL[g]}</span><span className="mem-caption">{money(list.reduce((s, r) => s + Math.max(0, r.balance), 0))}</span></div>
                <div className="table-wrap">
                  <table className="tbl">
                    <thead><tr><th>Khoản nợ</th><th className="num">Còn nợ</th><th>Lịch trả</th><th className="num">Đến hạn 30 ngày</th><th /></tr></thead>
                    <tbody>
                      {list.map((r) => (
                        <tr key={r.debt.id}>
                          <td>{r.debt.name}{r.debt.note && <div className="mem-caption">{r.debt.note}</div>}</td>
                          <td className="num"><b>{r.hasData ? money(r.balance) : 'Chưa có số'}</b>{r.autoPaid > 0 && <div className="mem-caption">ước tính theo lịch trừ</div>}</td>
                          <td>
                            <span className={`mem-tag ${r.overdue > 0 ? 'mem-tag-warning' : ''}`}>{SCHEDULE_LABEL[r.debt.schedule]}</span>
                            {r.debt.schedule === 'monthly' && r.nextDue && <div className="mem-caption">Kỳ tới {vnDate(r.nextDue)}</div>}
                            {r.debt.schedule === 'daily' && <div className="mem-caption">{money(r.debt.period_amount)} mỗi ngày</div>}
                          </td>
                          <td className="num">{r.due30 > 0 ? money(r.due30) : '—'}</td>
                          <td><button className="mem-btn mem-btn-sm" onClick={() => setOpenId(r.debt.id)}>Chi tiết</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
          {editing && <DebtDialog debt={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); d.reload() }} />}
          {current && !editing && <DetailDialog fromInventory={current.debt.source === 'inventory' && !!d.data.ivt} row={current} txs={d.data.txs.filter((t) => !usedTx.has(t.id))} canEdit={canEdit} onEdit={() => setEditing(current.debt)} onClose={() => setOpenId(null)} onChanged={d.reload} />}
        </>
      )}
    </div>
  )
}

function DebtDialog({ debt, onClose, onDone }: { debt: Debt | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [name, setName] = useState(debt?.name ?? '')
  const [grp, setGrp] = useState<DebtGroup>(debt?.grp ?? 'other')
  const [schedule, setSchedule] = useState<Schedule>(debt?.schedule ?? 'none')
  const [period, setPeriod] = useState(debt?.period_amount ?? 0)
  const [dueDay, setDueDay] = useState(debt?.due_day ? String(debt.due_day) : '')
  const [note, setNote] = useState(debt?.note ?? '')
  const [opening, setOpening] = useState(0)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return toast('Hãy nhập tên khoản nợ.')
    const day = Number(dueDay)
    if (schedule === 'monthly' && !(day >= 1 && day <= 31)) return toast('Hãy nhập ngày trả trong tháng (1 đến 31).')
    if (schedule === 'daily' && period <= 0) return toast('Hãy nhập số bị trừ mỗi ngày.')
    setBusy(true)
    try {
      const id = await saveDebt({ name: name.trim(), grp, schedule, period_amount: period, due_day: schedule === 'monthly' ? day : null, note: note.trim() }, debt?.id)
      if (!debt && opening > 0) await addEntry({ debt_id: id, entry_date: today(), kind: 'opening', amount: opening, note: '', tx_id: null })
      toast('Đã lưu'); onDone()
    } catch (er) { toast(errText(er)) } finally { setBusy(false) }
  }
  return (
    <Modal title={debt ? 'Sửa khoản nợ' : 'Thêm khoản nợ'} onClose={onClose}>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <label className="field"><span>Nợ ai, khoản gì</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="field"><span>Nhóm</span>
          <select className="input" value={grp} onChange={(e) => setGrp(e.target.value as DebtGroup)}>{(Object.keys(GROUP_LABEL) as DebtGroup[]).map((g) => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}</select></label>
        <label className="field"><span>Lịch trả</span>
          <select className="input" value={schedule} onChange={(e) => setSchedule(e.target.value as Schedule)}>{(Object.keys(SCHEDULE_LABEL) as Schedule[]).map((s) => <option key={s} value={s}>{SCHEDULE_LABEL[s]}</option>)}</select></label>
        {(schedule === 'daily' || schedule === 'monthly') && <label className="field"><span>{schedule === 'daily' ? 'Số bị trừ mỗi ngày (đ)' : 'Số trả mỗi tháng (đ)'}</span><MoneyInput value={period} onChange={setPeriod} /></label>}
        {schedule === 'monthly' && <label className="field"><span>Ngày trả trong tháng</span><input className="input" type="number" min={1} max={31} value={dueDay} onChange={(e) => setDueDay(e.target.value)} /></label>}
        {!debt && <label className="field"><span>Số còn nợ hôm nay (đ), để trống nếu chưa biết</span><MoneyInput value={opening} onChange={setOpening} /></label>}
        <label className="field"><span>Ghi chú</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="mem-btn" onClick={onClose}>Đóng</button>
          <button className="mem-btn mem-btn-primary" disabled={busy}>Lưu</button>
        </div>
      </form>
    </Modal>
  )
}

function DetailDialog({ fromInventory, row, txs, canEdit, onEdit, onClose, onChanged }: { fromInventory: boolean; row: DebtRow; txs: Tx[]; canEdit: boolean; onEdit: () => void; onClose: () => void; onChanged: () => void }) {
  const toast = useToast()
  const [kind, setKind] = useState<EntryKind>(!row.hasData ? 'opening' : row.debt.schedule === 'daily' ? 'charge' : 'payment')
  const [date, setDate] = useState(today())
  const [amount, setAmount] = useState(0)
  const [note, setNote] = useState('')
  const [txId, setTxId] = useState('')
  const [busy, setBusy] = useState(false)
  // Khoản bị trừ hằng ngày đã tự tính, không ghi "đã trả" tay để khỏi trừ hai lần
  const kinds: EntryKind[] = !row.hasData ? ['opening'] : row.debt.schedule === 'daily' ? ['charge'] : ['payment', 'charge']

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (amount <= 0) return toast('Hãy nhập số tiền.')
    setBusy(true)
    try {
      await addEntry({ debt_id: row.debt.id, entry_date: date, kind, amount, note: note.trim(), tx_id: kind === 'payment' && txId ? txId : null })
      toast('Đã ghi'); setAmount(0); setNote(''); setTxId(''); setKind(row.debt.schedule === 'daily' ? 'charge' : 'payment'); onChanged()
    } catch (er) { toast(errText(er)) } finally { setBusy(false) }
  }
  async function remove(id: string) {
    if (!confirm('Xóa dòng này?')) return
    try { await deleteEntry(id); toast('Đã xóa'); onChanged() } catch (er) { toast(errText(er)) }
  }

  return (
    <Modal title={`${row.debt.name} · còn nợ ${row.hasData ? money(row.balance) : 'chưa có số'}`} onClose={onClose} wide>
      <div className="stack">
        {fromInventory && <div className="mem-caption">Số còn nợ lấy tự động theo Inventory. Muốn cập nhật, vào Công nợ NCC → Còn nợ → Nhập file công nợ Inventory. Các dòng dưới chỉ là lịch sử cũ.</div>}
        {canEdit && !fromInventory && <div><button type="button" className="mem-btn mem-btn-sm" onClick={onEdit}>Sửa thông tin và lịch trả</button></div>}
        {row.entries.length === 0 ? <div className="mem-caption">Chưa có số chốt ban đầu.</div> : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>Ngày</th><th>Loại</th><th>Ghi chú</th><th className="num">Số tiền</th>{canEdit && !fromInventory && <th />}</tr></thead>
              <tbody>
                {row.entries.map((x) => (
                  <tr key={x.id}>
                    <td>{vnDate(x.entry_date)}</td>
                    <td>{ENTRY_LABEL[x.kind]}</td>
                    <td>{x.note || '—'}{x.tx_id && <div className="mem-caption">Đã gắn khoản chi trong sổ</div>}</td>
                    <td className="num">{x.kind === 'payment' ? '−' : ''}{money(x.amount)}</td>
                    {canEdit && !fromInventory && <td><button type="button" className="mem-btn mem-btn-sm" onClick={() => void remove(x.id)}>Xóa</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {row.autoPaid > 0 && <div className="mem-caption">Đã tự trừ theo lịch hằng ngày: {money(row.autoPaid)}.</div>}
        {canEdit && !fromInventory && (
          <form className="stack" onSubmit={(e) => void submit(e)}>
            <b>Ghi thêm</b>
            <label className="field"><span>Loại</span>
              <select className="input" value={kind} onChange={(e) => setKind(e.target.value as EntryKind)}>{kinds.map((k) => <option key={k} value={k}>{ENTRY_LABEL[k]}</option>)}</select></label>
            {kind === 'payment' && txs.length > 0 && (
              <label className="field"><span>Gắn khoản chi trong Sổ thu chi (nếu có)</span>
                <select className="input" value={txId} onChange={(e) => { const t = txs.find((x) => x.id === e.target.value); setTxId(t?.id ?? ''); if (t) { setAmount(t.amount); setDate(t.tx_date) } }}>
                  <option value="">Không gắn</option>
                  {txs.map((t) => <option key={t.id} value={t.id}>{vnDate(t.tx_date)} · {money(t.amount)} · {t.note.slice(0, 60)}</option>)}
                </select></label>
            )}
            <div className="row" style={{ gap: 10 }}>
              <label className="field" style={{ flex: 1 }}><span>{kind === 'payment' ? 'Số trừ vào nợ (đ), vay ngân hàng chỉ nhập phần gốc' : 'Số tiền (đ)'}</span><MoneyInput value={amount} onChange={setAmount} /></label>
              <label className="field" style={{ flex: 1 }}><span>Ngày</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
            </div>
            <label className="field"><span>Ghi chú</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></label>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="mem-btn" onClick={onClose}>Đóng</button>
              <button className="mem-btn mem-btn-primary" disabled={busy}>Ghi</button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  )
}
