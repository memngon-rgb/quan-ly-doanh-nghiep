import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../core/auth'
import { compressImage } from '../../core/image'
import { exportXlsx } from '../../core/excel'
import { money, num, today, vnDate } from '../../core/format'
import { BranchSelect } from '../../core/BranchSelect'
import { DateRangePicker, useDateRange } from '../../core/DateRange'
import { Empty, ErrorBox, Loading, Modal, MoneyInput, PageHead, errText, useAsync, useToast } from '../../core/ui'
import { IconDownload, IconPlus, IconUpload } from '../../core/icons'
import { addTx, deleteTx, listCategories, listTx, receiptUrl, updateTx, uploadReceipt } from './api'
import ImportPanel from './Import'
import SuggestCats from './SuggestCats'
import CategoryPicker from './CategoryPicker'
import { needsCategory, partnerLookup, suggestCategory } from './autocat'
import { listAccounts, listOrders, listPartners } from '../payables/api'
import { catLabel, METHOD_LABEL, type Category, type Method, type Tx, type TxType } from './types'

const PAGE = 150

export default function Ledger() {
  const { branchId, branches, can } = useAuth()
  const toast = useToast()
  const [range, setRange] = useDateRange()
  const [type, setType] = useState<'' | TxType>('')
  const [catId, setCatId] = useState('')
  const [method, setMethodF] = useState<'' | Method>('')
  const [q, setQ] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [editing, setEditing] = useState<Tx | 'new' | null>(null)
  const [importing, setImporting] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  const [todoMode, setTodoMode] = useState<'' | 'income' | 'expense'>('')
  const onlyTodo = todoMode !== ''

  const cats = useAsync(listCategories, [])
  const tx = useAsync(() => listTx(branchId, range.from, range.to), [branchId, range.from, range.to])

  const catName = useMemo(() => new Map((cats.data ?? []).map((c) => [c.id, catLabel(c)])), [cats.data])
  const branchName = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches])

  // Khoản cần người phân loại: chưa có danh mục, "Chi khác"/"Thu khác", "Chưa phân loại" hoặc ship chung chưa tách
  const todoCount = useMemo(() => { const c = { income: 0, expense: 0 }; for (const t of tx.data ?? []) if (needsCategory(t, cats.data ?? [])) c[t.type] += 1; return c }, [tx.data, cats.data])
  const todoIds = useMemo(() => new Set((tx.data ?? []).filter((t) => needsCategory(t, cats.data ?? [])).map((t) => t.id)), [tx.data, cats.data])

  // Tự phân loại: mỗi lần mở sổ, khoản nào đoán CHẮC CHẮN (theo NCC đã lưu hoặc luật rõ ràng) thì tự gán, có nút hoàn tác.
  // Khoản chỉ đoán được (cần xem) vẫn để người dùng duyệt trong "Gợi ý danh mục".
  const canEdit = can('finance.edit')
  const pay = useAsync(async () => {
    if (!canEdit) return null
    try { return { partners: await listPartners(), accounts: await listAccounts(), orders: await listOrders() } } catch { return { partners: [], accounts: [], orders: [] } }
  }, [canEdit])
  // Khoản người dùng đã hoàn tác thì không tự gán lại (nhớ trên máy này)
  const SKIP_KEY = 'mem-autocat-skip'
  const autoTried = useRef(new Set<string>(JSON.parse(localStorage.getItem(SKIP_KEY) ?? '[]') as string[]))
  const [autoDone, setAutoDone] = useState<{ id: string; prev: string | null }[]>([])
  useEffect(() => {
    if (!canEdit || !tx.data || !cats.data || !pay.data) return
    const look = partnerLookup(pay.data.partners, pay.data.accounts, pay.data.orders)
    const byName = new Map(cats.data.filter((c) => c.is_active).map((c) => [`${c.type}|${c.name}`, c]))
    const todo: { id: string; prev: string | null; cat: string }[] = []
    for (const t of tx.data) {
      if (autoTried.current.has(t.id) || !needsCategory(t, cats.data)) continue
      autoTried.current.add(t.id)
      const s = suggestCategory(t, look)
      const c = s?.conf === 'high' ? byName.get(`${t.type}|${s.cat}`) : undefined
      if (c && c.id !== t.category_id) todo.push({ id: t.id, prev: t.category_id, cat: c.id })
    }
    if (!todo.length) return
    ;(async () => {
      for (let i = 0; i < todo.length; i += 10) await Promise.all(todo.slice(i, i + 10).map((r) => updateTx(r.id, { category_id: r.cat })))
      setAutoDone((a) => [...a, ...todo.map(({ id, prev }) => ({ id, prev }))])
      tx.reload()
    })().catch((e) => toast(errText(e), true))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tx.data, cats.data, pay.data, canEdit])
  async function undoAuto() {
    try {
      for (let i = 0; i < autoDone.length; i += 10) await Promise.all(autoDone.slice(i, i + 10).map((r) => updateTx(r.id, { category_id: r.prev })))
      const skip = new Set(JSON.parse(localStorage.getItem(SKIP_KEY) ?? '[]') as string[])
      autoDone.forEach((r) => skip.add(r.id))
      localStorage.setItem(SKIP_KEY, JSON.stringify([...skip]))
      toast(`Đã hoàn tác ${autoDone.length} khoản`)
      setAutoDone([])
      tx.reload()
    } catch (e) { toast(errText(e), true) }
  }

  const rows = useMemo(() => {
    const kw = q.trim().toLowerCase()
    return (tx.data ?? []).filter(
      (t) =>
        (!onlyTodo || (todoIds.has(t.id) && t.type === todoMode)) &&
        (!type || t.type === type) &&
        (!catId || t.category_id === catId) &&
        (!method || t.method === method) &&
        (!kw || t.note.toLowerCase().includes(kw) || (t.counterparty_name ?? '').toLowerCase().includes(kw) || (t.counterparty_account ?? '').includes(kw) || (catName.get(t.category_id ?? '') ?? '').toLowerCase().includes(kw)),
    )
  }, [tx.data, type, catId, method, q, catName, onlyTodo, todoMode, todoIds])

  const totals = useMemo(() => {
    let inc = 0
    let exp = 0
    rows.forEach((t) => (t.type === 'income' ? (inc += t.amount) : (exp += t.amount)))
    return { inc, exp }
  }, [rows])

  async function remove(t: Tx) {
    if (!confirm(`Xóa khoản ${t.type === 'income' ? 'thu' : 'chi'} ${money(t.amount)} ngày ${vnDate(t.tx_date)}?`)) return
    try {
      await deleteTx(t.id)
      toast('Đã xóa')
      tx.reload()
    } catch (e) {
      toast(errText(e), true)
    }
  }

  async function quickCat(t: Tx, category_id: string) {
    try {
      await updateTx(t.id, { category_id: category_id || null })
      tx.reload()
    } catch (e) {
      toast(errText(e), true)
    }
  }

  async function openReceipt(path: string) {
    try {
      window.open(await receiptUrl(path), '_blank', 'noopener')
    } catch (e) {
      toast(errText(e), true)
    }
  }

  async function exportFile() {
    await exportXlsx(
      `so-thu-chi-${range.from}_${range.to}`,
      ['Ngày', 'Chi nhánh', 'Loại', 'Danh mục', 'Hình thức', 'Số tiền', 'Người nhận/gửi', 'Số tài khoản đối ứng', 'Ghi chú'],
      rows.map((t) => [
        vnDate(t.tx_date), branchName.get(t.branch_id) ?? '', t.type === 'income' ? 'Thu' : 'Chi',
        catName.get(t.category_id ?? '') ?? '', METHOD_LABEL[t.method], t.amount, t.counterparty_name ?? '', t.counterparty_account ?? '', t.note,
      ]),
    )
  }

  return (
    <div className="stack">
      <PageHead
        controls={<><DateRangePicker value={range} onChange={setRange} /><BranchSelect /></>}
        eyebrow="Tài chính"
        title="Sổ thu chi"
        sub="Ghi nhận dòng tiền hằng ngày: kế toán chi theo lệnh công ty, thu chi tiền mặt cửa hàng."
        right={
          <>
            <button className="mem-btn" onClick={() => void exportFile()} disabled={!rows.length}><IconDownload /> Xuất Excel</button>
            {can('finance.edit') && <button className="mem-btn" onClick={() => setSuggesting(true)} disabled={!tx.data?.length}>Gợi ý danh mục</button>}
            {can('finance.import') && <button className="mem-btn" onClick={() => setImporting(true)}><IconUpload /> Nhập file</button>}
            {can('finance.write') && <button className="mem-btn mem-btn-primary" onClick={() => setEditing('new')}><IconPlus /> Thêm khoản</button>}
          </>
        }
      />

      {autoDone.length > 0 && (
        <div className="alert good" role="status">
          <div style={{ flex: 1 }}><span className="t">Đã tự phân loại {autoDone.length} khoản</span> theo nhà cung cấp đã lưu và các luật chắc chắn (lương, BHXH, ví Grab, MoMo…).</div>
          <button className="mem-btn mem-btn-sm" onClick={() => void undoAuto()}>Hoàn tác</button>
        </div>
      )}
      {todoIds.size > 0 && (
        <div className="alert warn" role="status">
          <div style={{ flex: 1 }}>
            <span className="t">{todoIds.size} khoản cần phân loại</span>: {todoCount.income} khoản thu, {todoCount.expense} khoản chi (chưa có danh mục, đang là Chi khác/Thu khác, hoặc ship chung chưa tách) trong khoảng đang xem. Bấm “Gợi ý danh mục” để duyệt các khoản hệ thống chỉ đoán được.
            {onlyTodo ? ' Đang chỉ hiện các khoản này: chọn danh mục ngay trong cột "Danh mục", lưu tự động.' : ''}
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            <button className={`mem-btn mem-btn-sm ${todoMode === 'income' ? 'mem-btn-primary' : ''}`} disabled={!todoCount.income} onClick={() => { setTodoMode(todoMode === 'income' ? '' : 'income'); setLimit(PAGE) }}>Thu chưa phân loại ({todoCount.income})</button>
            <button className={`mem-btn mem-btn-sm ${todoMode === 'expense' ? 'mem-btn-primary' : ''}`} disabled={!todoCount.expense} onClick={() => { setTodoMode(todoMode === 'expense' ? '' : 'expense'); setLimit(PAGE) }}>Chi chưa phân loại ({todoCount.expense})</button>
            {onlyTodo && <button className="mem-btn mem-btn-sm" onClick={() => { setTodoMode(''); setLimit(PAGE) }}>Xem tất cả</button>}
          </div>
        </div>
      )}

      <div className="mem-card stack">
        <div className="row">
          <select className="input" style={{ width: 'auto' }} value={type} onChange={(e) => setType(e.target.value as '' | TxType)} aria-label="Lọc loại">
            <option value="">Thu và chi</option><option value="income">Chỉ thu</option><option value="expense">Chỉ chi</option>
          </select>
          <div style={{ minWidth: 200 }}><CategoryPicker ariaLabel="Lọc danh mục" emptyLabel="Mọi danh mục" cats={cats.data ?? []} value={catId} onChange={setCatId} /></div>
          <select className="input" style={{ width: 'auto' }} value={method} onChange={(e) => setMethodF(e.target.value as '' | Method)} aria-label="Lọc hình thức">
            <option value="">Mọi hình thức</option>
            {(Object.keys(METHOD_LABEL) as Method[]).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
          </select>
          <input className="input" style={{ flex: 1, minWidth: 160 }} placeholder="Tìm theo ghi chú, danh mục, người nhận..." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm kiếm" />
        </div>

        <div className="mem-grid-3">
          <div><div className="mem-caption">Tổng thu</div><div className="mem-kpi pos">{money(totals.inc)}</div></div>
          <div><div className="mem-caption">Tổng chi</div><div className="mem-kpi neg">{money(totals.exp)}</div></div>
          <div><div className="mem-caption">Chênh lệch</div><div className="mem-kpi">{money(totals.inc - totals.exp)}</div></div>
        </div>

        {tx.loading || cats.loading ? <Loading /> : tx.error || cats.error ? <ErrorBox error={tx.error ?? cats.error} retry={() => { tx.reload(); cats.reload() }} /> : rows.length === 0 ? (
          <Empty title="Chưa có khoản nào" hint="Bấm “Thêm khoản” để nhập thu chi, hoặc “Nhập file” để tải báo cáo thu chi từ iPOS (D03)." />
        ) : (
          <>
            <div className="table-wrap">
              <table className="tbl">
                <thead><tr><th>Ngày</th>{!branchId && <th>Chi nhánh</th>}<th>Danh mục</th><th>{type === 'income' ? 'Người gửi' : type === 'expense' ? 'Người nhận' : 'Người nhận/gửi'}</th><th>Ghi chú</th><th>Hình thức</th><th className="num">Số tiền</th><th /></tr></thead>
                <tbody>
                  {rows.slice(0, limit).map((t) => (
                    <tr key={t.id}>
                      <td>{vnDate(t.tx_date)}</td>
                      {!branchId && <td>{branchName.get(t.branch_id) ?? '—'}</td>}
                      <td>
                        {onlyTodo && can('finance.edit') ? (
                          <CategoryPicker minWidth={220} ariaLabel="Đổi danh mục" cats={(cats.data ?? []).filter((c) => c.type === t.type && c.is_active)} value={t.category_id ?? ''} onChange={(v) => void quickCat(t, v)} />
                        ) : (catName.get(t.category_id ?? '') ?? '—')}
                      </td>
                      <td>{t.counterparty_name || t.counterparty_account ? <>{t.counterparty_name || t.counterparty_account}{t.counterparty_name && t.counterparty_account && <div className="mem-caption">{t.counterparty_account}</div>}</> : <span className="mem-caption">—</span>}</td>
                      <td>{t.note || <span className="mem-caption">—</span>}</td>
                      <td><span className="mem-tag mem-tag-neutral">{METHOD_LABEL[t.method]}</span></td>
                      <td className={`num ${t.type === 'income' ? 'pos' : 'neg'}`}>{t.type === 'income' ? '+' : '−'}{num(t.amount)}</td>
                      <td className="num">
                        {t.receipt_path && <button className="mem-btn mem-btn-sm" onClick={() => void openReceipt(t.receipt_path!)}>Ảnh</button>}{' '}
                        {can('finance.edit') && (
                          <>
                            <button className="mem-btn mem-btn-sm" onClick={() => setEditing(t)}>Sửa</button>{' '}
                            {can('finance.delete') && <button className="mem-btn mem-btn-sm mem-btn-danger" onClick={() => void remove(t)}>Xóa</button>}
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="spread mem-caption">
              <span>Hiển thị {Math.min(limit, rows.length)} / {rows.length}</span>
              {limit < rows.length && <button className="mem-btn mem-btn-sm" onClick={() => setLimit(limit + PAGE)}>Xem thêm</button>}
            </div>
          </>
        )}
      </div>

      {importing && (
        <Modal title="Nhập file thu chi tiền mặt" onClose={() => setImporting(false)} wide>
          <ImportPanel mode="tx" onDone={() => tx.reload()} />
        </Modal>
      )}

      {suggesting && (
        <SuggestCats txs={tx.data ?? []} cats={cats.data ?? []} branchName={(id) => branchName.get(id) ?? ''} onClose={() => setSuggesting(false)} onDone={() => tx.reload()} />
      )}

      {editing && (
        <TxForm
          tx={editing === 'new' ? null : editing}
          cats={cats.data ?? []}
          onClose={() => setEditing(null)}
          onSaved={() => { tx.reload() }}
        />
      )}
    </div>
  )
}

function TxForm({ tx, cats, onClose, onSaved }: { tx: Tx | null; cats: Category[]; onClose: () => void; onSaved: () => void }) {
  const { branches, branchId } = useAuth()
  const toast = useToast()
  const [type, setType] = useState<TxType>(tx?.type ?? 'expense')
  const [date, setDate] = useState(tx?.tx_date ?? today())
  const [branch, setBranch] = useState(tx?.branch_id ?? (branchId || branches[0]?.id || ''))
  const [catId, setCatId] = useState(tx?.category_id ?? '')
  const [amount, setAmount] = useState(tx?.amount ?? 0)
  const [method, setMethod] = useState<Method>(tx?.method ?? 'cash')
  const [note, setNote] = useState(tx?.note ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const options = cats.filter((c) => c.type === type && (c.is_active || c.id === catId))

  async function submit(e: FormEvent, again = false) {
    e.preventDefault()
    if (!branch) return setErr('Chưa có chi nhánh. Hãy vào Quản trị → Người dùng để thêm chi nhánh trước.')
    if (!amount) return setErr('Hãy nhập số tiền.')
    setBusy(true)
    setErr('')
    try {
      let receipt = tx?.receipt_path ?? null
      if (file) receipt = await uploadReceipt(branch, await compressImage(file))
      const body = {
        branch_id: branch, tx_date: date, type, category_id: catId || null, amount, method, note: note.trim(),
        receipt_path: receipt, source: tx?.source ?? ('manual' as const), external_key: tx?.external_key ?? null,
      }
      if (tx) await updateTx(tx.id, body)
      else await addTx(body)
      toast(tx ? 'Đã lưu thay đổi' : 'Đã thêm khoản')
      onSaved()
      if (again && !tx) {
        setAmount(0); setNote(''); setFile(null)
      } else onClose()
    } catch (e2) {
      setErr(errText(e2))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={tx ? 'Sửa khoản thu chi' : 'Thêm khoản thu chi'} onClose={onClose}>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        {branches.length === 0 && <div className="alert warn"><div><span className="t">Chưa có chi nhánh nào.</span> Hãy đóng cửa sổ này, vào <a href="#/admin/users">Quản trị → Người dùng</a> để thêm chi nhánh (tên cửa hàng) trước.</div></div>}
        <div className="seg" role="group" aria-label="Loại khoản">
          <button type="button" className={type === 'expense' ? 'on exp' : ''} onClick={() => { setType('expense'); setCatId('') }}>Chi</button>
          <button type="button" className={type === 'income' ? 'on' : ''} onClick={() => { setType('income'); setCatId('') }}>Thu</button>
        </div>
        <div className="form-grid">
          <div className="field"><label htmlFor="f-date">Ngày</label><input id="f-date" className="input" type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="field"><label htmlFor="f-amt">Số tiền (đ)</label><MoneyInput id="f-amt" value={amount} onChange={setAmount} /></div>
          {branches.length > 1 && (
            <div className="field"><label htmlFor="f-br">Chi nhánh</label>
              <select id="f-br" className="input" value={branch} onChange={(e) => setBranch(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
          )}
          <div className="field"><label htmlFor="f-cat">Danh mục</label>
            <CategoryPicker id="f-cat" cats={options} value={catId} onChange={setCatId} /></div>
          <div className="field"><label htmlFor="f-m">Hình thức</label>
            <select id="f-m" className="input" value={method} onChange={(e) => setMethod(e.target.value as Method)}>
              {(Object.keys(METHOD_LABEL) as Method[]).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</select></div>
        </div>
        <div className="field"><label htmlFor="f-note">Ghi chú</label><textarea id="f-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ví dụ: Lệnh chi số 125, trả tiền điện tháng 10" /></div>
        <div className="field"><label htmlFor="f-file">Ảnh chứng từ (không bắt buộc)</label>
          <input id="f-file" className="input" type="file" accept="image/*" capture="environment" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {tx?.receipt_path && !file && <span className="mem-caption">Khoản này đã có ảnh chứng từ.</span>}</div>
        {err && <div className="alert bad" role="alert">{err}</div>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="mem-btn" onClick={onClose}>Hủy</button>
          {!tx && <button type="button" className="mem-btn" disabled={busy || branches.length === 0} onClick={(e) => void submit(e as unknown as FormEvent, true)}>Lưu và nhập tiếp</button>}
          <button className="mem-btn mem-btn-primary" disabled={busy || branches.length === 0}>{busy ? 'Đang lưu...' : 'Lưu'}</button>
        </div>
      </form>
    </Modal>
  )
}
