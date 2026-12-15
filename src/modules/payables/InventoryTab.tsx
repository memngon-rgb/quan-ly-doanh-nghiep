import { useRef, useState } from 'react'
import { readTable } from '../../core/excel'
import { addDays, money, num, today, vnDate } from '../../core/format'
import { IconUpload } from '../../core/icons'
import { Empty, ErrorBox, Loading, Modal, errText, useAsync, useToast } from '../../core/ui'
import type { PayData } from './DebtTab'
import { agingRows, dueBy, overdue, termOf, DEFAULT_CODE, FALLBACK_TERM, PRIORITY_LABEL, type Priority, type Term } from './aging'
import { deleteTerm, latestBalances, listLinks, listTerms, parseInventory, parsePeriod, saveBalances, saveTerm, setLink, setPeriodFrom, suggestCode, suspectOrders, totalDebt } from './inventory'
import type { IvtBalance, IvtRow } from './inventory'

export default function InventoryTab({ data, canEdit }: { data: PayData; canEdit: boolean }) {
  const toast = useToast()
  const file = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<IvtRow[] | null>(null)
  const [asOf, setAsOf] = useState(today())
  const [from, setFrom] = useState('')
  const [busy, setBusy] = useState(false)
  const [termDlg, setTermDlg] = useState<{ code: string; name: string } | null>(null)
  const d = useAsync(async () => {
    const [balances, links, terms] = await Promise.all([latestBalances(), listLinks(), listTerms()])
    return { balances, links, terms }
  }, [])

  if (d.loading && !d.data) return <Loading />
  if (d.error || !d.data) return <ErrorBox error={d.error} retry={d.reload} />
  if (d.data.balances === null) return <div className="mem-card">Chưa có bảng dữ liệu. Hãy chạy file <b>0027_inventory_debt.sql</b> trong Supabase rồi tải lại trang.</div>

  const balances: IvtBalance[] = d.data.balances
  const partnerOfAccount = new Map(data.accounts.map((a) => [a.account_no, a.partner_id]))
  const partnerById = new Map(data.partners.map((p) => [p.id, p]))
  const codeOfPartner = new Map(d.data.links.map((l) => [l.partner_id, l.code]))
  const known = new Set(balances.map((b) => b.code))

  const pending = data.orders.filter((o) => o.status === 'pending')
  const byCode = new Map<string, number>()
  const loose = new Map<string, { id: string | null; name: string; sum: number; count: number }>()
  for (const o of pending) {
    const pid = partnerOfAccount.get(o.account_no) ?? null
    const code = pid ? codeOfPartner.get(pid) : undefined
    if (code && known.has(code)) { byCode.set(code, (byCode.get(code) ?? 0) + o.amount); continue }
    const partner = pid ? partnerById.get(pid) : undefined
    if (partner?.kind === 'operating') continue
    const key = pid ?? o.supplier_raw
    const x = loose.get(key) ?? { id: pid, name: partner?.name ?? o.supplier_raw, sum: 0, count: 0 }
    x.sum += o.amount; x.count += 1
    loose.set(key, x)
  }
  const rows = balances
    .map((b) => ({ b, ordered: byCode.get(b.code) ?? 0, partners: d.data!.links.filter((l) => l.code === b.code).map((l) => partnerById.get(l.partner_id)).filter(Boolean) }))
    .filter((r) => r.b.closing !== 0 || r.ordered > 0)
    .sort((x, y) => y.b.closing - x.b.closing)
  const debt = totalDebt(balances)
  const ordered = rows.reduce((s, r) => s + r.ordered, 0)
  const notOrdered = rows.reduce((s, r) => s + Math.max(0, r.b.closing - r.ordered), 0)
  const looseList = [...loose.values()].sort((a, b) => b.sum - a.sum)
  const suspects = suspectOrders(data.orders)
  const now = today()
  const aging = new Map(agingRows(balances, d.data.terms, d.data.links, data.accounts, data.orders).map((a) => [a.code, a]))
  const late = [...aging.values()].map((a) => overdue(a, now))
  const lateSum = late.reduce((s, x) => s + x.amount, 0)
  const due7 = [...aging.values()].reduce((s, a) => s + dueBy(a, addDays(now, 6)), 0) - lateSum
  const defTerm = d.data.terms.find((t) => t.code === DEFAULT_CODE)?.term_days ?? FALLBACK_TERM
  const periodFrom = balances[0]?.period_from ?? null

  async function pick(f: File | undefined) {
    if (!f) return
    try {
      const table = await readTable(f)
      const rows = parseInventory(table)
      const p = parsePeriod(table)
      setAsOf(p?.to && p.to <= today() ? p.to : today())
      setFrom(p?.from ?? `${today().slice(0, 7)}-01`)
      setPreview(rows)
    } catch (e) { toast(errText(e), true) }
    if (file.current) file.current.value = ''
  }
  async function save() {
    if (!preview) return
    setBusy(true)
    if (from && from > asOf) return toast('Ngày đầu kỳ phải trước ngày chốt', true)
    try { await saveBalances(asOf, preview, from || null); toast('Đã lưu số công nợ'); setPreview(null); d.reload() } catch (e) { toast(errText(e), true) } finally { setBusy(false) }
  }
  async function changePeriod(v: string) {
    if (!v || !balances.length || v > balances[0].as_of) return
    try { await setPeriodFrom(balances[0].as_of, v); d.reload() } catch (e) { toast(errText(e), true) }
  }
  async function link(partnerId: string, code: string | null) {
    try { await setLink(partnerId, code); d.reload() } catch (e) { toast(errText(e), true) }
  }

  return (
    <div className="stack">
      <div className="spread" style={{ flexWrap: 'wrap', gap: 10 }}>
        <span className="mem-caption row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {balances.length ? <>
            Kỳ từ
            {canEdit
              ? <input className="input" type="date" style={{ width: 150 }} aria-label="Ngày đầu kỳ" value={periodFrom ?? ''} max={balances[0].as_of} onChange={(e) => void changePeriod(e.target.value)} />
              : <b>{periodFrom ? vnDate(periodFrom) : '?'}</b>}
            đến {vnDate(balances[0].as_of)}
            {!periodFrom && <span className="mem-tag mem-tag-warning">Chưa có ngày đầu kỳ, tuổi nợ đang tạm tính từ đầu tháng</span>}
          </> : 'Chưa nhập số nào'}
        </span>
        {canEdit && <>
          <input ref={file} type="file" accept=".xlsx,.csv" style={{ display: 'none' }} onChange={(e) => void pick(e.target.files?.[0])} />
          <button className="mem-btn mem-btn-primary" onClick={() => file.current?.click()}><IconUpload /> Nhập file công nợ Inventory</button>
        </>}
      </div>

      {suspects.length > 0 && (
        <div className="mem-card stack">
          <b>Đừng duyệt vội: {suspects.length} lệnh có thể đã chi rồi</b>
          {suspects.map((s) => (
            <div key={s.order.id} className="spread" style={{ flexWrap: 'wrap', gap: 6 }}>
              <span>{s.order.supplier_raw}<span className="mem-caption"> · {s.order.order_no} · {s.reason}</span></span>
              <b>{money(s.order.amount)}</b>
            </div>
          ))}
        </div>
      )}

      {balances.length === 0 ? (
        <div className="mem-card"><Empty title="Chưa có số từ Inventory" hint="Trên Inventory: Công nợ → Báo cáo theo dõi → Công nợ nhà cung cấp → bấm Lọc → xuất Excel, rồi nhập file đó vào đây." /></div>
      ) : (
        <>
          <div className="mem-grid-4">
            <div className="mem-card"><div className="mem-caption">Còn nợ theo Inventory</div><div className="mem-kpi">{money(debt)}</div></div>
            <div className="mem-card"><div className="mem-caption">Đã lên lệnh, chờ duyệt</div><div className="mem-kpi">{money(ordered)}</div></div>
            <div className="mem-card"><div className="mem-caption">Chưa lên lệnh</div><div className="mem-kpi">{money(notOrdered)}</div></div>
            <div className="mem-card"><div className="mem-caption">Quá hạn (ước tính)</div><div className="mem-kpi">{money(lateSum)}</div>
              <div className="mem-caption">Đến hạn 7 ngày tới: {money(due7)}</div></div>
          </div>
          <div className="mem-caption">
            Tuổi nợ ước tính vì file Inventory không có từng hóa đơn: coi như trả nợ cũ trước và hàng nhập đều các ngày trong kỳ. Hạn mặc định {defTerm} ngày
            {canEdit && <> · <button className="mem-btn mem-btn-sm" onClick={() => setTermDlg({ code: DEFAULT_CODE, name: 'Hạn mặc định' })}>Đổi hạn mặc định</button></>}
          </div>
          <div className="mem-card stack">
            <b>Theo nhà cung cấp</b>
            <div className="table-wrap">
              <table className="tbl">
                <thead><tr><th>Nhà cung cấp</th><th className="num">Còn nợ</th><th>Hạn trả</th><th className="num">Quá hạn</th><th className="num">Đến hạn 7 ngày</th><th className="num">Lệnh chờ duyệt</th><th className="num">Chưa lên lệnh</th></tr></thead>
                <tbody>
                  {rows.map(({ b, ordered: o, partners }) => (
                    <tr key={b.code}>
                      <td>
                        {/* Gọi nhà cung cấp theo tên người nhận trên lệnh chuyển tiền; tên Inventory chỉ để tra */}
                        {partners.length === 0 ? (
                          <>{b.name}<div className="mem-caption">Chưa có tên trên lệnh</div></>
                        ) : (
                          <>
                            {partners.map((p) => (
                              <div key={p!.id} className="row" style={{ gap: 6 }}>
                                <span>{p!.name}</span>
                                {canEdit && <button className="mem-btn mem-btn-sm" onClick={() => void link(p!.id, null)}>Bỏ gắn</button>}
                              </div>
                            ))}
                            <div className="mem-caption">Inventory: {b.name}</div>
                          </>
                        )}
                      </td>
                      <td className="num"><b>{money(b.closing)}</b>{(aging.get(b.code)?.paidSince ?? 0) > 0 && <div className="mem-caption">Đã trả sau ngày chốt {money(aging.get(b.code)!.paidSince)}</div>}</td>
                      <AgingCells a={aging.get(b.code)} now={now} term={termOf(b.code, d.data!.terms)} own={d.data!.terms.some((t) => t.code === b.code)}
                        onEdit={canEdit ? () => setTermDlg({ code: b.code, name: b.name }) : undefined} />
                      <td className="num">{o ? money(o) : '—'}{o > b.closing && <div><span className="mem-tag mem-tag-warning">Lệnh lớn hơn nợ, kiểm lại</span></div>}</td>
                      <td className="num">{b.closing > o ? money(b.closing - o) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {looseList.length > 0 && (
            <div className="mem-card stack">
              <b>Lệnh chờ duyệt chưa gắn nhà cung cấp ({money(looseList.reduce((s, x) => s + x.sum, 0))})</b>
              <span className="mem-caption">Chọn tên tương ứng trên Inventory để biết còn bao nhiêu chưa lên lệnh. Chỉ cần gắn một lần.</span>
              {looseList.map((x) => {
                const guess = x.id ? suggestCode(x.name, balances) : ''
                const guessName = balances.find((b) => b.code === guess)?.name
                return (
                  <div key={x.id ?? x.name} className="spread" style={{ flexWrap: 'wrap', gap: 8 }}>
                    <span>{x.name}<span className="mem-caption"> · {num(x.count)} lệnh · {money(x.sum)}</span></span>
                    {!x.id ? <span className="mem-caption">Chưa có trong tab Nhà cung cấp</span> : canEdit && (
                      <span className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        {guess && <button className="mem-btn mem-btn-sm" onClick={() => void link(x.id!, guess)}>Gắn “{guessName}”</button>}
                        <select className="input" value="" aria-label={`Nhà cung cấp Inventory của ${x.name}`} onChange={(e) => e.target.value && void link(x.id!, e.target.value)}>
                          <option value="">Chọn nhà cung cấp</option>
                          {[...balances].sort((a, b) => a.name.localeCompare(b.name, 'vi')).map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
                        </select>
                      </span>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {termDlg && <TermDialog code={termDlg.code} name={termDlg.name} cur={termOf(termDlg.code, d.data.terms)} own={d.data.terms.some((t) => t.code === termDlg.code)}
        onClose={() => setTermDlg(null)} onDone={() => { setTermDlg(null); d.reload() }} />}

      {preview && (
        <Modal title="Lưu số công nợ từ Inventory" onClose={() => setPreview(null)}>
          <div className="stack">
            <div>Đọc được <b>{preview.length}</b> nhà cung cấp, <b>{preview.filter((r) => r.closing > 0).length}</b> nhà còn nợ, tổng <b>{money(preview.reduce((s, r) => s + Math.max(0, r.closing), 0))}</b>.</div>
            <div className="mem-caption">So tổng này với dòng cộng cuối bảng trên Inventory trước khi lưu.</div>
            <div className="form-grid">
              <label className="field"><span>Kỳ báo cáo từ ngày</span><input className="input" type="date" value={from} max={asOf} onChange={(e) => setFrom(e.target.value)} /></label>
              <label className="field"><span>Số chốt ngày (đến ngày)</span><input className="input" type="date" value={asOf} max={today()} onChange={(e) => setAsOf(e.target.value)} /></label>
            </div>
            <div className="mem-caption">Đúng với khoảng ngày đã lọc trên Inventory. Ngày đầu kỳ dùng để ước tính nợ nào đã quá hạn.</div>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="mem-btn" onClick={() => setPreview(null)}>Đóng</button>
              <button className="mem-btn mem-btn-primary" disabled={busy} onClick={() => void save()}>Lưu</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

function AgingCells({ a, now, term, own, onEdit }: { a?: ReturnType<typeof agingRows>[number]; now: string; term: Term; own: boolean; onEdit?: () => void }) {
  const late = a ? overdue(a, now) : { amount: 0, maxDays: 0 }
  const soon = a ? dueBy(a, addDays(now, 6)) - late.amount : 0
  return (
    <>
      <td style={{ whiteSpace: 'nowrap' }}>
        {onEdit ? <button className="mem-btn mem-btn-sm" title="Sửa hạn trả và mức ưu tiên" onClick={onEdit}>{term.term_days} ngày</button> : `${term.term_days} ngày`}
        {!own && <span className="mem-caption"> mặc định</span>}
        {term.priority !== 2 && <div><span className={`mem-tag ${term.priority === 1 ? 'mem-tag-success' : 'mem-tag-neutral'}`}>{PRIORITY_LABEL[term.priority]}</span></div>}
      </td>
      <td className="num">{late.amount ? <><b style={{ color: 'var(--mem-danger)' }}>{money(late.amount)}</b><div className="mem-caption">lâu nhất ~{late.maxDays} ngày</div></> : '—'}</td>
      <td className="num">{soon > 0 ? money(soon) : '—'}</td>
    </>
  )
}

function TermDialog({ code, name, cur, own, onClose, onDone }: { code: string; name: string; cur: Term; own: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const isDef = code === DEFAULT_CODE
  const [days, setDays] = useState(String(cur.term_days))
  const [priority, setPriority] = useState<Priority>(cur.priority)
  const [note, setNote] = useState(cur.note)
  const [busy, setBusy] = useState(false)
  async function run(f: () => Promise<void>) {
    setBusy(true)
    try { await f(); onDone() } catch (e) { toast(errText(e), true) } finally { setBusy(false) }
  }
  const n = Number(days)
  return (
    <Modal title={isDef ? 'Hạn trả mặc định' : `Hạn trả: ${name}`} onClose={onClose}>
      <div className="stack">
        <div className="form-grid">
          <label className="field"><span>Số ngày được nợ (từ ngày nhận hàng)</span><input className="input" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} autoFocus /></label>
          {!isDef && (
            <label className="field"><span>Mức ưu tiên khi thiếu tiền</span>
              <select className="input" value={priority} onChange={(e) => setPriority(Number(e.target.value) as Priority)}>
                {([1, 2, 3] as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
              </select></label>
          )}
        </div>
        {!isDef && <label className="field"><span>Ghi chú</span><input className="input" value={note} placeholder="vd: dừng giao nếu nợ quá 2 tuần" onChange={(e) => setNote(e.target.value)} /></label>}
        <div className="mem-caption">{isDef ? 'Áp dụng cho nhà cung cấp chưa đặt hạn riêng.' : 'Ưu tiên: hàng chủ lực, NCC dừng giao khi nợ. Có thể lùi: NCC cho nợ thoải mái.'}</div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          {own && !isDef && <button className="mem-btn" disabled={busy} onClick={() => void run(() => deleteTerm(code))}>Về mặc định</button>}
          <button className="mem-btn" onClick={onClose}>Đóng</button>
          <button className="mem-btn mem-btn-primary" disabled={busy || !days || n > 365} onClick={() => void run(() => saveTerm({ code, term_days: n, priority: isDef ? 2 : priority, note: isDef ? '' : note }))}>Lưu</button>
        </div>
      </div>
    </Modal>
  )
}
