import { useMemo, useState } from 'react'
import { money, vnDate } from '../../core/format'
import { Empty, Loading, Modal, errText, useAsync, useToast } from '../../core/ui'
import { listAccounts, listOrders, listPartners } from '../payables/api'
import { needsCategory, partnerLookup, suggestCategory, UNCLASSIFIED } from './autocat'
import { updateTx } from './api'
import { catLabel, PL_SECTION_LABEL, type Category, type Tx } from './types'

/** Gợi ý danh mục cho các khoản chi chưa phân loại hoặc đang là "Chi khác". Người dùng duyệt rồi mới lưu. */
export default function SuggestCats({ txs, cats, branchName, onClose, onDone }: {
  txs: Tx[]; cats: Category[]; branchName: (id: string) => string; onClose: () => void; onDone: () => void
}) {
  const toast = useToast()
  const info = useAsync(async () => {
    try { return { partners: await listPartners(), accounts: await listAccounts(), orders: await listOrders() } } catch { return { partners: [], accounts: [], orders: [] } }
  }, [])
  const byName = useMemo(() => new Map(cats.filter((c) => c.is_active).map((c) => [`${c.type}|${c.name}`, c])), [cats])

  const list = useMemo(() => {
    if (!info.data) return []
    const look = partnerLookup(info.data.partners, info.data.accounts, info.data.orders)
    return txs.filter((t) => needsCategory(t, cats)).map((t) => {
      const s = suggestCategory(t, look)
      const cat = s ? byName.get(`${t.type}|${s.cat}`) : undefined
      // Chưa đoán được: gom vào "Chưa phân loại" để người dùng tự phân loại sau
      const fallback = s ? undefined : byName.get(`${t.type}|${UNCLASSIFIED[t.type]}`)
      return { t, s, catId: cat?.id ?? fallback?.id ?? '', missing: !!s && !cat }
    })
  }, [info.data, txs, cats, byName])

  const [pick, setPick] = useState<Record<string, string>>({})
  const [off, setOff] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)

  const rows = list.map((r) => ({ ...r, cur: pick[r.t.id] ?? r.catId }))
  const isOn = (r: (typeof rows)[number]) => !!r.cur && !off.has(r.t.id) && (r.s?.conf === 'high' || !r.s || pick[r.t.id] !== undefined || on.has(r.t.id))
  const [on, setOn] = useState<Set<string>>(new Set())
  const chosen = rows.filter(isOn)
  const missing = rows.filter((r) => r.missing).length
  const optionList = (type: Tx['type']) => [...byName.values()].filter((c) => c.type === type).sort((a, b) => a.sort - b.sort)

  async function apply() {
    setBusy(true)
    try {
      for (let i = 0; i < chosen.length; i += 10)
        await Promise.all(chosen.slice(i, i + 10).map((r) => updateTx(r.t.id, { category_id: r.cur })))
      toast(`Đã gán danh mục cho ${chosen.length} khoản`)
      onDone()
      onClose()
    } catch (e) {
      toast(errText(e), true)
    } finally {
      setBusy(false)
    }
  }

  const toggle = (r: (typeof rows)[number]) => {
    if (isOn(r)) { setOff((s) => new Set(s).add(r.t.id)); setOn((s) => { const n = new Set(s); n.delete(r.t.id); return n }) }
    else { setOff((s) => { const n = new Set(s); n.delete(r.t.id); return n }); setOn((s) => new Set(s).add(r.t.id)) }
  }

  return (
    <Modal title="Gợi ý danh mục" onClose={onClose} wide>
      {info.loading ? <Loading /> : rows.length === 0 ? (
        <Empty title="Không có khoản nào cần phân loại" hint="Mọi khoản chi trong khoảng đang xem đã có danh mục cụ thể." />
      ) : (
        <div className="stack">
          <p className="mem-caption" style={{ margin: 0 }}>
            Chỉ xét khoản thu, chi chưa có danh mục, đang là “Chi khác”, “Thu khác” hoặc “Ship, vận chuyển” chung. Dòng chắc chắn được chọn sẵn; dòng đoán (“cần xem”) bạn tự tick sau khi kiểm tra. Có thể đổi danh mục ngay trong bảng.
          </p>
          {missing > 0 && <div className="alert warn"><div><span className="t">{missing} dòng có gợi ý nhưng danh mục chưa tồn tại.</span> Chạy các file SQL 0011, 0012 và 0013 trên Supabase để thêm danh mục mới.</div></div>}
          <div className="table-wrap" style={{ maxHeight: 420, overflow: 'auto' }}>
            <table className="tbl">
              <thead><tr><th /><th>Ngày</th><th>Nội dung</th><th className="num">Số tiền</th><th>Danh mục gợi ý</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.t.id}>
                    <td><input type="checkbox" checked={isOn(r)} disabled={!r.cur} onChange={() => toggle(r)} aria-label="Chọn dòng" /></td>
                    <td>{vnDate(r.t.tx_date)}</td>
                    <td style={{ maxWidth: 280 }}>
                      <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={r.t.note}>{r.t.note || '—'}</div>
                      <div className="mem-caption">{branchName(r.t.branch_id)}{r.s ? ` · ${r.s.why}` : ' · chưa đoán được, gom vào “Chưa phân loại”'}{r.s?.conf === 'low' && <span className="mem-tag mem-tag-warning" style={{ marginLeft: 6 }}>cần xem</span>}</div>
                    </td>
                    <td className={`num ${r.t.type === 'income' ? 'pos' : 'neg'}`}>{money(r.t.amount)}</td>
                    <td>
                      <select className="input" value={r.cur} onChange={(e) => setPick((p) => ({ ...p, [r.t.id]: e.target.value }))} aria-label="Danh mục">
                        <option value="">— Giữ nguyên —</option>
                        {optionList(r.t.type).map((c) => <option key={c.id} value={c.id}>{catLabel(c)}{c.pl_section ? ` · ${PL_SECTION_LABEL[c.pl_section]}` : ''}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="spread">
            <span className="mem-caption">Đã chọn {chosen.length} / {rows.length} khoản</span>
            <div className="row">
              <button className="mem-btn" onClick={onClose}>Đóng</button>
              <button className="mem-btn mem-btn-primary" disabled={busy || chosen.length === 0} onClick={() => void apply()}>{busy ? 'Đang lưu...' : `Gán danh mục cho ${chosen.length} khoản`}</button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}
