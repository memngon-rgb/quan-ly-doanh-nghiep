import { useRef, useState } from 'react'
import { readTable } from '../../core/excel'
import { money, num, today, vnDate } from '../../core/format'
import { IconUpload } from '../../core/icons'
import { Empty, ErrorBox, Loading, Modal, errText, useAsync, useToast } from '../../core/ui'
import type { PayData } from './DebtTab'
import { latestBalances, listLinks, parseInventory, saveBalances, setLink, suggestCode, suspectOrders, totalDebt } from './inventory'
import type { IvtBalance, IvtRow } from './inventory'

export default function InventoryTab({ data, canEdit }: { data: PayData; canEdit: boolean }) {
  const toast = useToast()
  const file = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<IvtRow[] | null>(null)
  const [asOf, setAsOf] = useState(today())
  const [busy, setBusy] = useState(false)
  const d = useAsync(async () => {
    const [balances, links] = await Promise.all([latestBalances(), listLinks()])
    return { balances, links }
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

  async function pick(f: File | undefined) {
    if (!f) return
    try { setPreview(parseInventory(await readTable(f))); setAsOf(today()) } catch (e) { toast(errText(e), true) }
    if (file.current) file.current.value = ''
  }
  async function save() {
    if (!preview) return
    setBusy(true)
    try { await saveBalances(asOf, preview); toast('Đã lưu số công nợ'); setPreview(null); d.reload() } catch (e) { toast(errText(e), true) } finally { setBusy(false) }
  }
  async function link(partnerId: string, code: string | null) {
    try { await setLink(partnerId, code); d.reload() } catch (e) { toast(errText(e), true) }
  }

  return (
    <div className="stack">
      <div className="spread" style={{ flexWrap: 'wrap', gap: 10 }}>
        <span className="mem-caption">{balances.length ? `Số chốt ngày ${vnDate(balances[0].as_of)}` : 'Chưa nhập số nào'}</span>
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
          </div>
          <div className="mem-card stack">
            <b>Theo nhà cung cấp</b>
            <div className="table-wrap">
              <table className="tbl">
                <thead><tr><th>Nhà cung cấp</th><th className="num">Còn nợ</th><th className="num">Lệnh chờ duyệt</th><th className="num">Chưa lên lệnh</th></tr></thead>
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
                      <td className="num"><b>{money(b.closing)}</b></td>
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

      {preview && (
        <Modal title="Lưu số công nợ từ Inventory" onClose={() => setPreview(null)}>
          <div className="stack">
            <div>Đọc được <b>{preview.length}</b> nhà cung cấp, <b>{preview.filter((r) => r.closing > 0).length}</b> nhà còn nợ, tổng <b>{money(preview.reduce((s, r) => s + Math.max(0, r.closing), 0))}</b>.</div>
            <div className="mem-caption">So tổng này với dòng cộng cuối bảng trên Inventory trước khi lưu.</div>
            <label className="field"><span>Số chốt ngày</span><input className="input" type="date" value={asOf} max={today()} onChange={(e) => setAsOf(e.target.value)} /></label>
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
