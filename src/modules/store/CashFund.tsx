import { Fragment, useEffect, useMemo, useState } from 'react'
import { clearDraft, readDraft, writeDraft } from '../../core/draft'
import { MonthNav } from '../../core/DateRange'
import { createPortal } from 'react-dom'
import { useAuth } from '../../core/auth'
import { pickBranch } from '../../core/BranchSelect'
import { addDays, money, monthLabel, monthRange, num, shiftMonth, thisMonth, today, vnDate } from '../../core/format'
import { ErrorBox, Loading, Modal, errText, useAsync, useToast } from '../../core/ui'
import { listShiftCloses } from '../finance/api'
import { isStore } from './PhotoBits'
import { cashHistoryMissing, deleteHandover, handOverSlip, handoverTableMissing, listCashHistory, listHandovers, receiveHandover, saveHandover, type CashAction, type CashHandover, type CashHistory, type HandoverDraft } from './api'
import { bookStartOf, cashBook, dm, outDay } from './cashBook'
import { DENOMS, denomTotal, moneyWords, nextHandoverDate, nextSlipNo, sheetCount, type Denoms } from './cashLogic'

/** Địa chỉ in trên phiếu (theo hóa đơn POS). Chi nhánh chưa có thì để dòng chấm cho viết tay. */
const ADDRESS: Record<string, string> = { 'cửu long': '25/17/1 Cửu Long, Phường 02, Tân Bình, TP. Hồ Chí Minh' }
const addressOf = (name: string) => Object.entries(ADDRESS).find(([k]) => name.toLowerCase().includes(k))?.[1] ?? ''
const LOOKBACK = 45
const DEST: Record<string, string> = { bank: 'Nộp ngân hàng', advance: 'Tạm ứng bếp tổng' }
type Person = { name: string; phone: string; role: string }
/** "09:15 ngày 14/12/2026" */
const fmtStamp = (iso: string) => {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())} ngày ${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`
}
const ACTION: Record<CashAction, string> = { create: 'Lập phiếu', edit: 'Sửa', hand: 'Bàn giao', receive: 'Xác nhận nộp', delete: 'Xoá' }
const STATUS: Record<string, string> = { counted: 'Chưa nộp', handed: 'Đã bàn giao', received: 'Đã nộp', cancelled: 'Huỷ' }
/** Các ô đổi giữa hai bản phiếu, ghi gọn: "Đã đếm 4.900.000 → 4.920.000" */
function changesOf(b: Partial<CashHandover>, a: Partial<CashHandover>): string[] {
  const out: string[] = []
  const money2 = (k: 'expected' | 'amount', label: string) => { if (Number(b[k] ?? 0) !== Number(a[k] ?? 0)) out.push(`${label} ${num(Number(b[k] ?? 0))} → ${num(Number(a[k] ?? 0))}`) }
  if (b.period_from !== a.period_from || b.period_to !== a.period_to) out.push(`Kỳ ${dm(b.period_from ?? '')}–${dm(b.period_to ?? '')} → ${dm(a.period_from ?? '')}–${dm(a.period_to ?? '')}`)
  if (b.handover_date !== a.handover_date) out.push(`Ngày nộp ${vnDate(b.handover_date ?? '')} → ${vnDate(a.handover_date ?? '')}`)
  money2('expected', 'Phải nộp')
  money2('amount', 'Đã đếm')
  if (b.payer_name !== a.payer_name) out.push(`Người nộp ${b.payer_name || '—'} → ${a.payer_name || '—'}`)
  if (b.receiver_name !== a.receiver_name) out.push(`Người nhận ${b.receiver_name || '—'} → ${a.receiver_name || '—'}`)
  if (b.diff_reason !== a.diff_reason) out.push(`Giải trình: ${a.diff_reason || '—'}`)
  if (b.status !== a.status) out.push(`${STATUS[b.status ?? ''] ?? b.status} → ${STATUS[a.status ?? ''] ?? a.status}`)
  if (a.destination && b.destination !== a.destination) out.push(`${DEST[a.destination]}${a.dest_note ? ` · ${a.dest_note}` : ''}`)
  return out
}
function historyText(h: CashHistory): string {
  const x = h.after ?? h.before ?? {}
  const base = `${num(Number(x.amount ?? 0))}đ · kỳ ${dm(x.period_from ?? '')}–${dm(x.period_to ?? '')}`
  if (h.action === 'create') return base
  if (h.action === 'delete') return `${base} · ${STATUS[h.before?.status ?? ''] ?? ''}${h.reason ? ` · Lý do: ${h.reason}` : ''}`
  // bàn giao / xác nhận nộp: cột Thao tác đã nói đổi trạng thái, không ghi lại
  const c = h.before && h.after ? changesOf({ ...h.before, status: h.after.status }, h.after) : []
  if (h.action === 'hand') return `${base}${h.after?.receiver_name ? ` · cho ${h.after.receiver_name}` : ''}`
  return c.join(' · ') || base
}

function SlipBadge({ status }: { status: CashHandover['status'] }) {
  if (status === 'received') return <span className="cf-paid">Đã nộp</span>
  if (status === 'handed') return <span className="cf-handed">Đã bàn giao</span>
  return <span className="cf-unpaid">Chưa nộp</span>
}

export default function CashFund() {
  const { branches: all, branchId, setBranchId, can, access } = useAuth()
  const toast = useToast()
  const branches = all.filter(isStore)
  // Phiếu đang lập dở (chuyển app trên điện thoại, trang tải lại vẫn mở lại phiếu)
  const slipKey = `slip:${access?.profile.id ?? ''}`
  const [saved] = useState(() => readDraft<{ br: string; d: HandoverDraft }>(slipKey))
  // cửa hàng theo ô chọn chi nhánh chung ở đầu trang; phiếu lập dở của cửa hàng khác thì chuyển về cửa hàng đó
  useEffect(() => { if (saved?.br && saved.br !== branchId && branches.some((b) => b.id === saved.br)) setBranchId(saved.br) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const br = pickBranch(branches, branchId)
  const branch = branches.find((b) => b.id === br)
  const now = today()
  const [ym, setYm] = useState(thisMonth())
  const mr = monthRange(ym)
  const back = addDays(now, -LOOKBACK)
  const to = mr.to > now ? now : mr.to
  const slips = useAsync(() => (br ? listHandovers(br) : Promise.resolve([])), [br])
  // Sổ quỹ mở từ đầu tháng có phiếu nộp đầu tiên (chưa có phiếu: đầu tháng của 45 ngày trước) và cố định ở đó,
  // nên tồn đầu kỳ tháng nào cũng đúng bằng tồn cuối kỳ tháng trước
  const bookStart = bookStartOf(slips.data ?? [], back)
  const from = slips.loading ? '' : mr.from < bookStart ? mr.from : bookStart
  const shifts = useAsync(() => (br && from ? listShiftCloses(br, from, to) : Promise.resolve([])), [br, from, to])
  const [form, setForm] = useState<HandoverDraft | null>(saved?.d ?? null)
  const [printing, setPrinting] = useState<HandoverDraft | null>(null)
  const [confirming, setConfirming] = useState<CashHandover | null>(null)
  const [handing, setHanding] = useState<CashHandover | null>(null)
  const [stamp, setStamp] = useState('')
  // ô đang mở chi tiết: ngày + cột (thu / chi)
  const [openDay, setOpenDay] = useState<string | null>(null)
  const toggle = (k: string) => setOpenDay(openDay === k ? null : k)
  const openHand = (h: CashHandover) => { setStamp(fmtStamp(new Date().toISOString())); setHanding(h) }
  const canMake = can('store.close') || can('store.cash')
  const isOwner = access?.profile.role === 'owner'
  // Chủ xoá được mọi phiếu; người lập phiếu chỉ xoá khi chưa bàn giao
  const canDelete = (h: CashHandover) => isOwner || (h.status === 'counted' && canMake)
  const history = useAsync(() => (br ? listCashHistory(br, mr.from, mr.to).catch(() => [] as CashHistory[]) : Promise.resolve([])), [br, mr.from, mr.to])
  const [removing, setRemoving] = useState<CashHandover | null>(null)
  const [showHist, setShowHist] = useState(false)
  const [reason, setReason] = useState('')
  async function removeSlip(h: CashHandover) {
    try {
      await deleteHandover(h.id, reason.trim())
      if (form?.id === h.id) { clearDraft(slipKey); setForm(null) }
      toast(`Đã xoá phiếu ${h.slip_no}.`)
      setRemoving(null)
      slips.reload()
      history.reload()
    } catch (e) { toast(errText(e), true) }
  }

  const data = useMemo(() => {
    const last = mr.to < now ? mr.to : now
    const book = cashBook(shifts.data ?? [], slips.data ?? [], mr.from, last, bookStart)
    const { live, byDay, slipOf } = book
    const totalOf = (d: string) => byDay.get(d)?.net ?? 0
    const lastTo = live.reduce<string | null>((m, h) => (!m || h.period_to > m ? h.period_to : m), null)
    const firstDay = [...byDay.keys()].sort()[0] ?? now
    let oldest: string | null = null
    for (let d = firstDay; d <= now; d = addDays(d, 1)) if (byDay.has(d) && !slipOf(d)) { oldest = d; break }
    // số phải nộp của một kỳ: các ngày chưa thuộc phiếu khác (phiếu đang sửa vẫn tính ngày của chính nó)
    const sumRange = (a: string, b: string, except?: string) => {
      let s = 0
      for (let d = a; d <= b; d = addDays(d, 1)) { const h = slipOf(d); if (!h || h.id === except) s += totalOf(d) }
      return s
    }
    const inMonth = (d: string | null) => !!d && d >= mr.from && d <= mr.to
    const monthSlips = live.filter((h) => (h.period_to >= mr.from && h.period_from <= mr.to) || inMonth(outDay(h)))
    return { ...book, lastTo, oldest, sumRange, monthSlips }
  }, [shifts.data, slips.data, now, mr.from, mr.to, bookStart])

  // người nộp / người nhận đã ghi ở các phiếu trước (phiếu mới nhất trước) để gợi ý và tự điền
  const people = useMemo(() => {
    const m = new Map<string, Person>()
    const add = (name: string, phone: string, role: string) => {
      const k = name.trim()
      if (k && !m.has(k.toLowerCase())) m.set(k.toLowerCase(), { name: k, phone, role })
    }
    for (const h of slips.data ?? []) { add(h.payer_name, h.payer_phone, h.payer_role); add(h.receiver_name, h.receiver_phone, h.receiver_role) }
    return m
  }, [slips.data])

  const newSlip = (): HandoverDraft => {
    // kỳ mặc định: từ ngày sau phiếu trước (hoặc ngày cũ nhất còn trong quỹ) đến hôm qua; sửa được trong phiếu
    const hd = nextHandoverDate(now)
    const yest = addDays(now, -1)
    const start = data.lastTo ? addDays(data.lastTo, 1) : data.oldest ?? yest
    const p = { from: start <= yest ? start : yest, to: yest }
    const yy = now.slice(2, 4) + now.slice(5, 7)
    return {
      branch_id: br, slip_no: nextSlipNo(yy, (slips.data ?? []).map((h) => h.slip_no)), handover_date: hd, period_from: p.from, period_to: p.to,
      expected: data.sumRange(p.from, p.to), amount: 0, denoms: {},
      ...(() => {
        // người nộp: tài khoản đang đăng nhập; người nhận: người nhận của phiếu gần nhất
        const me = access?.profile.full_name ?? ''
        const p0 = people.get(me.trim().toLowerCase())
        const last = (slips.data ?? [])[0]
        return {
          payer_name: me, payer_phone: p0?.phone ?? '', payer_role: p0?.role || 'Thu ngân',
          receiver_name: last?.receiver_name ?? '', receiver_phone: last?.receiver_phone ?? '', receiver_role: last?.receiver_role || 'Quản lý vận hành',
        }
      })(),
      content: `Nộp doanh thu tiền mặt ${dm(p.from)}–${vnDate(p.to)}`, diff_reason: '', status: 'counted', destination: '', dest_note: '',
    }
  }

  if (!branches.length) return <div className="mem-card">Chưa có cửa hàng.</div>
  const loading = shifts.loading || slips.loading
  const err = shifts.error || slips.error

  return (
    <div className="stack">
      <div className="spread">
        <div className="row">
          <MonthNav value={ym} onChange={setYm} />
        </div>
        {canMake && <button className="mem-btn mem-btn-primary" disabled={loading || !!err} onClick={() => setForm(newSlip())}>Lập phiếu nộp tiền</button>}
      </div>

      {loading ? <Loading /> : err ? <ErrorBox error={err} retry={() => { shifts.reload(); slips.reload() }} /> : (
        <>
          {handoverTableMissing && <p className="mem-caption cf-warn">Chưa chạy migration 0036_cash_fund.sql trên Supabase nên chưa lưu được phiếu nộp tiền.</p>}
          <div className="mem-card">
            <div className="ut-sum cf-sum">
              <div><span>Tồn đầu kỳ</span><b>{money(data.open)}</b><small>{mr.from > bookStart ? `cuối kỳ ${monthLabel(shiftMonth(ym, -1)).replace('Tháng ', 'T')}` : ''}</small></div>
              <div><span>Thu</span><b>{money(data.thu)}</b><small>{data.inc ? `gồm thu khác ${num(data.inc)}` : ''}</small></div>
              <div><span>Chi</span><b>{money(data.chi)}</b><small>{data.paid ? `gồm nộp ${num(data.paid)}` : ''}</small></div>
              <div className="ut-total"><span>Tồn cuối kỳ</span><b>{money(data.close)}</b></div>
            </div>
            <div className="ut-sum cf-sum cf-sum2">
              <div><span>Tiền két</span><b>{money(data.float)}</b></div>
              <div><span>Tổng tiền</span><b>{money(data.paid + data.close)}</b></div>
              <div><span>Đã nộp</span><b>{money(data.paid)}</b><small>{data.waiting ? `${num(data.waiting)} chờ QLVH nộp` : ''}</small></div>
              <div className="ut-total"><span>Chưa nộp</span><b>{money(data.close)}</b>
                <small>{ym === thisMonth() && data.close > 0 ? `dự kiến nộp ${vnDate(nextHandoverDate(now))}` : ''}</small>
              </div>
            </div>
          </div>

          <div className="mem-card">
            <div className="spread cf-head">
              <div className="section-title">Phiếu nộp tiền</div>
              <button type="button" className="mem-btn mem-btn-sm" aria-expanded={showHist} onClick={() => setShowHist(!showHist)}>
                Lịch sử{history.data?.length ? ` (${history.data.length})` : ''}
              </button>
            </div>
            {!data.monthSlips.length ? <p className="mem-caption">Chưa có phiếu nào.</p> : (
              <div className="table-wrap"><table className="tbl cf-tbl cf-center">
                <thead><tr><th>Số</th><th>Ngày nộp</th><th>Kỳ</th><th>Phải nộp</th><th>Đã đếm</th><th>Lệch</th><th>Trạng thái</th><th /></tr></thead>
                <tbody>{data.monthSlips.map((h) => {
                  const diff = h.amount - h.expected
                  return (
                    <tr key={h.id}>
                      <td>{h.slip_no}</td>
                      <td className="num">{vnDate(h.handover_date)}</td>
                      <td className="num">{dm(h.period_from)}–{dm(h.period_to)}</td>
                      <td className="num">{num(h.expected)}</td>
                      <td className="num">{num(h.amount)}</td>
                      <td className={`num ${diff ? 'cf-bad' : ''}`}>{diff ? num(diff) : '—'}</td>
                      <td><SlipBadge status={h.status} />{h.status !== 'counted' && h.handed_at && <small className="ut-sub">bàn giao {fmtStamp(h.handed_at)}</small>}{h.destination && <small className="ut-sub">{DEST[h.destination]}{h.dest_note ? ` · ${h.dest_note}` : ''}</small>}</td>
                      <td className="ut-act">
                        <div className="row cf-act">
                          {h.status === 'counted' && canMake && <button className="mem-btn mem-btn-sm" onClick={() => setForm({ ...h })}>Sửa</button>}
                          <button className="mem-btn mem-btn-sm" onClick={() => setPrinting(h)}>In</button>
                          {canDelete(h) && <button className="mem-btn mem-btn-sm" onClick={() => { setReason(''); setRemoving(h) }}>Xoá</button>}
                          {h.status === 'counted' && canMake && <button className="mem-btn mem-btn-sm mem-btn-primary" onClick={() => openHand(h)}>Xác nhận bàn giao</button>}
                          {(h.status === 'counted' || h.status === 'handed') && can('store.cash') && <button className="mem-btn mem-btn-sm mem-btn-primary" onClick={() => setConfirming(h)}>Xác nhận nộp</button>}
                        </div>
                      </td>
                    </tr>
                  )
                })}</tbody>
              </table></div>
            )}
            {showHist && <div className="cf-hist-title">Lịch sử điều chỉnh</div>}
            {showHist && (cashHistoryMissing ? <p className="mem-caption cf-warn">Chưa chạy migration 0043_cash_history.sql trên Supabase nên chưa ghi lịch sử.</p>
              : !history.data?.length ? <p className="mem-caption">Tháng này chưa có điều chỉnh nào.</p> : (
              <div className="table-wrap"><table className="tbl cf-tbl cf-hist">
                <thead><tr><th>Thời gian</th><th>Số phiếu</th><th>Thao tác</th><th>Người làm</th><th>Nội dung</th></tr></thead>
                <tbody>{history.data.map((h) => (
                  <tr key={h.id} className={h.action === 'delete' ? 'cf-hist-del' : ''}>
                    <td className="num">{fmtStamp(h.changed_at)}</td>
                    <td className="cf-c">{h.slip_no}</td>
                    <td className="cf-c">{ACTION[h.action]}</td>
                    <td>{h.changed_by_name || '—'}</td>
                    <td className="cf-hist-txt">{historyText(h)}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            ))}
          </div>

          <div className="mem-card">
            <div className="section-title">Sổ quỹ tiền mặt</div>
            <div className="table-wrap"><table className="tbl cf-tbl cf-book cf-cols keep">
              <thead>
                <tr><th rowSpan={2} className="cf-date">Ngày</th><th colSpan={2} className="cf-g cf-gs">Ca sáng</th><th colSpan={2} className="cf-g cf-gs">Ca tối</th><th rowSpan={2} className="cf-gs">Nộp tiền</th><th colSpan={2} className="cf-g cf-gs cf-sum">Tổng ngày</th><th rowSpan={2} className="cf-sep">Tồn</th><th rowSpan={2}>Trạng thái</th></tr>
                <tr><th className="cf-gs">Thu</th><th>Chi</th><th className="cf-gs">Thu</th><th>Chi</th><th className="cf-gs cf-sum">Thu</th><th className="cf-sum">Chi</th></tr>
              </thead>
              <tbody>
                <tr className="cf-open"><td className="cf-date">Đầu kỳ</td><td colSpan={7} className="cf-gs" /><td className="num cf-sep">{num(data.open)}</td><td /></tr>
                {data.rows.map((x) => {
                  const part = (k: string) => x.parts.find((p) => p.key === k)
                  // ô số bấm vào xem chi tiết ngay dưới dòng ngày
                  const cell = (k: string, col: 'thu' | 'chi', v: number, cls = '') => {
                    const id = `${x.d}|${k}|${col}`
                    return <td className={`num ${cls}`}>{v ? <button type="button" className="cf-chi" aria-expanded={openDay === id} onClick={() => toggle(id)}>{num(v)}</button> : ''}</td>
                  }
                  const m = part('morning'), e = part('evening'), o = part('out')
                  const opened = openDay?.startsWith(`${x.d}|`) ? openDay.split('|') : null
                  let detail: { title: string; list: { label: string; sub: string; amount: number }[] } | null = null
                  if (opened) {
                    const [, k, col] = opened
                    const p = k === 'all' ? null : part(k)
                    const list = col === 'thu' ? (p ? p.thuItems : x.thuItems) : (p ? p.items : x.items)
                    detail = { title: `${col === 'thu' ? 'Thu' : 'Chi'} · ${p ? p.label.toLowerCase() : 'cả ngày'} ${dm(x.d)}`, list }
                  }
                  return (
                    <Fragment key={x.d}>
                      <tr className={`${x.parts.length ? '' : 'cf-none'}${opened ? ' cf-on' : ''}`}>
                        <td className="cf-date">{dm(x.d)}</td>
                        {cell('morning', 'thu', m?.thu ?? 0, 'cf-gs')}
                        {cell('morning', 'chi', m?.chi ?? 0)}
                        {cell('evening', 'thu', e?.thu ?? 0, 'cf-gs')}
                        {cell('evening', 'chi', e?.chi ?? 0)}
                        {cell('out', 'chi', o?.chi ?? 0, 'cf-gs')}
                        {cell('all', 'thu', x.thu, 'cf-gs cf-sum')}
                        {cell('all', 'chi', x.chi, 'cf-sum')}
                        <td className="num cf-sep">{num(x.bal)}</td>
                        <td className="cf-st">{x.has ? <SlipBadge status={x.slip?.status ?? 'counted'} /> : ''}</td>
                      </tr>
                      {detail && (
                        <tr className="cf-detail"><td colSpan={10}>
                          <div className="cf-dhead">{detail.title}</div>
                          {detail.list.map((it, j) => (
                            <div key={j} className="cf-item"><span>{it.label}<small>{it.sub}</small></span><b>{num(it.amount)}</b></div>
                          ))}
                        </td></tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td className="cf-date">Cộng</td>
                  <td className="num cf-gs">{num(data.sums.morning.thu)}</td><td className="num">{num(data.sums.morning.chi)}</td>
                  <td className="num cf-gs">{num(data.sums.evening.thu)}</td><td className="num">{num(data.sums.evening.chi)}</td>
                  <td className="num cf-gs">{num(data.sums.out.chi)}</td>
                  <td className="num cf-gs cf-sum">{num(data.thu)}</td><td className="num cf-sum">{num(data.chi)}</td>
                  <td className="num cf-sep">{num(data.close)}</td><td />
                </tr>
              </tfoot>
            </table></div>
          </div>
        </>
      )}

      {form && (
        <SlipForm draft={form} people={people} branchName={branch?.name ?? ''} sumRange={data.sumRange} onClose={() => { clearDraft(slipKey); setForm(null) }}
          onChange={(d) => writeDraft(slipKey, { br, d })}
          onPrint={(d) => setPrinting(d)}
          onSave={async (d) => {
            const no = await saveHandover(d)
            toast(no === d.slip_no ? `Đã lưu phiếu ${no}.` : `Số ${d.slip_no} đã có, phiếu được lưu với số ${no}. Nếu đã in thì in lại.`)
            clearDraft(slipKey)
            setForm(null)
            slips.reload()
            history.reload()
          }} />
      )}
      {removing && (
        <Modal title={`Xoá phiếu ${removing.slip_no}`} onClose={() => setRemoving(null)}>
          <div className="stack">
            <p className="cf-confirm">
              Phiếu <b>{removing.slip_no}</b>, kỳ {dm(removing.period_from)}–{vnDate(removing.period_to)}, số tiền <b>{money(removing.amount)}</b>, trạng thái <b>{STATUS[removing.status]}</b>.
            </p>
            {removing.status !== 'counted' && <p className="mem-caption cf-bad">Phiếu này đã bàn giao. Xoá đi thì các ngày trong kỳ trở lại "chưa nộp" trong sổ quỹ.</p>}
            <div className="field"><label htmlFor="cf-del-reason">Lý do xoá</label>
              <input id="cf-del-reason" className="input" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ví dụ: phiếu tạo thử, lập sai kỳ" />
            </div>
            <p className="mem-caption">Phiếu xoá rồi không khôi phục được, nhưng vẫn còn trong Lịch sử điều chỉnh.</p>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="mem-btn" onClick={() => setRemoving(null)}>Đóng</button>
              <button className="mem-btn mem-btn-primary" disabled={!reason.trim()} onClick={() => void removeSlip(removing)}>Xoá phiếu</button>
            </div>
          </div>
        </Modal>
      )}
      {handing && (
        <Modal title={`Bàn giao tiền phiếu ${handing.slip_no}`} onClose={() => setHanding(null)}>
          <div className="stack">
            <p className="cf-confirm">
              Bạn xác nhận đã bàn giao số tiền <b>{money(handing.amount)}</b> <i>({moneyWords(handing.amount).toLowerCase()})</i>,
              doanh thu tiền mặt {dm(handing.period_from)}–{vnDate(handing.period_to)}, cho <b>{handing.receiver_name || '…'}</b>{handing.receiver_role ? ` (${handing.receiver_role})` : ''}
              {' '}lúc <b>{stamp}</b>.
            </p>
            {!handing.receiver_name.trim() && <p className="mem-caption cf-bad">Phiếu chưa ghi người nhận tiền, bấm Sửa để ghi trước.</p>}
            <p className="mem-caption">Giờ và ngày do hệ thống tự ghi lúc bấm xác nhận. Sau khi xác nhận, phiếu không được chỉnh sửa nữa.</p>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="mem-btn" onClick={() => setHanding(null)}>Đóng</button>
              <button className="mem-btn mem-btn-primary" disabled={!handing.receiver_name.trim()} onClick={async () => {
                try { await handOverSlip(handing.id); toast(`Đã bàn giao phiếu ${handing.slip_no}.`); setHanding(null); slips.reload(); history.reload() } catch (e) { toast(errText(e), true) }
              }}>Xác nhận đã bàn giao</button>
            </div>
          </div>
        </Modal>
      )}
      {confirming && (
        <ConfirmForm slip={confirming} onClose={() => setConfirming(null)} onDone={async (dest, note) => {
          try { await receiveHandover(confirming.id, dest, note); toast(`Đã xác nhận nộp phiếu ${confirming.slip_no}.`); setConfirming(null); slips.reload(); history.reload() } catch (e) { toast(errText(e), true) }
        }} />
      )}
      {printing && <PrintSlip slip={printing} branchName={branch?.name ?? ''} onDone={() => setPrinting(null)} />}
    </div>
  )
}

/* ---------- Phiếu nộp tiền: nhập người nộp, người nhận, đếm số tờ ---------- */
function SlipForm({ draft, people, branchName, sumRange, onClose, onChange, onSave, onPrint }: {
  draft: HandoverDraft; people: Map<string, Person>; branchName: string; sumRange: (a: string, b: string, except?: string) => number
  onClose: () => void; onChange: (d: HandoverDraft) => void; onSave: (d: HandoverDraft) => Promise<void>; onPrint: (d: HandoverDraft) => void
}) {
  const [d, setD] = useState<HandoverDraft>(draft)
  useEffect(() => { if (d !== draft) onChange(d) }, [d]) // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = (p: Partial<HandoverDraft>) => setD((x) => ({ ...x, ...p }))
  // gõ hoặc chọn tên đã có thì tự điền số điện thoại và chức vụ đã ghi lần trước
  const setPerson = (who: 'payer' | 'receiver', name: string) => {
    const p = people.get(name.trim().toLowerCase())
    if (who === 'payer') set({ payer_name: name, ...(p ? { payer_phone: p.phone, payer_role: p.role || d.payer_role } : {}) })
    else set({ receiver_name: name, ...(p ? { receiver_phone: p.phone, receiver_role: p.role || d.receiver_role } : {}) })
  }
  const setPeriod = (p: Partial<Pick<HandoverDraft, 'period_from' | 'period_to'>>) => {
    const n = { ...d, ...p }
    // đổi kỳ thì tính lại số phải nộp (phiếu đang sửa vẫn tính các ngày của chính nó)
    set({ ...p, expected: sumRange(n.period_from, n.period_to, d.id), content: `Nộp doanh thu tiền mặt ${dm(n.period_from)}–${vnDate(n.period_to)}` })
  }
  const total = denomTotal(d.denoms)
  const sheets = sheetCount(d.denoms)
  const diff = total - d.expected
  const setCount = (v: number, raw: string) => {
    const n = raw.replace(/\D/g, '')
    const denoms: Denoms = { ...d.denoms }
    if (n === '') delete denoms[String(v)]
    else denoms[String(v)] = Number(n)
    set({ denoms, amount: denomTotal(denoms) })
  }
  const save = async () => {
    setErr('')
    if (!total) return setErr('Chưa đếm số tờ.')
    if (!d.payer_name.trim()) return setErr('Chưa ghi người nộp tiền.')
    if (diff !== 0 && !d.diff_reason.trim()) return setErr(`Tổng số tờ lệch ${num(diff)}đ so với số phải nộp — ghi lý do.`)
    setBusy(true)
    try { await onSave({ ...d, amount: total }) } catch (e) { setErr(errText(e)) } finally { setBusy(false) }
  }

  return (
    <Modal title={`Phiếu nộp tiền ${d.slip_no}`} onClose={onClose} wide>
      <div className="stack cf-form">
        <div className="cf-grid">
          <label><span>Ngày nộp</span><input className="input" type="date" value={d.handover_date} onChange={(e) => set({ handover_date: e.target.value })} /></label>
          <label><span>Kỳ từ ngày</span><input className="input" type="date" value={d.period_from} onChange={(e) => setPeriod({ period_from: e.target.value })} /></label>
          <label><span>Đến ngày</span><input className="input" type="date" value={d.period_to} onChange={(e) => setPeriod({ period_to: e.target.value })} /></label>
        </div>
        <div className="mem-grid-2">
          <div className="stack cf-people">
            <b>Người nộp tiền</b>
            <input className="input" placeholder="Họ tên" aria-label="Người nộp tiền" list="cf-people" autoComplete="off" value={d.payer_name} onChange={(e) => setPerson('payer', e.target.value)} />
            <div className="cf-grid2">
              <input className="input" placeholder="Số điện thoại" inputMode="tel" aria-label="Số điện thoại người nộp" value={d.payer_phone} onChange={(e) => set({ payer_phone: e.target.value })} />
              <input className="input" placeholder="Chức vụ" aria-label="Chức vụ người nộp" value={d.payer_role} onChange={(e) => set({ payer_role: e.target.value })} />
            </div>
            <b>Người nhận tiền</b>
            <input className="input" placeholder="Họ tên" aria-label="Người nhận tiền" list="cf-people" autoComplete="off" value={d.receiver_name} onChange={(e) => setPerson('receiver', e.target.value)} />
            <datalist id="cf-people">{[...people.values()].map((p) => <option key={p.name} value={p.name}>{[p.role, p.phone].filter(Boolean).join(' · ')}</option>)}</datalist>
            <div className="cf-grid2">
              <input className="input" placeholder="Số điện thoại" inputMode="tel" aria-label="Số điện thoại người nhận" value={d.receiver_phone} onChange={(e) => set({ receiver_phone: e.target.value })} />
              <input className="input" placeholder="Chức vụ" aria-label="Chức vụ người nhận" value={d.receiver_role} onChange={(e) => set({ receiver_role: e.target.value })} />
            </div>
            <b>Nội dung</b>
            <input className="input" aria-label="Nội dung" value={d.content} onChange={(e) => set({ content: e.target.value })} />
            <div className="cf-expected"><span>Phải nộp theo các ca đã chốt</span><b>{money(d.expected)}</b></div>
          </div>

          <div>
            <table className="tbl keep cf-count">
              <thead><tr><th>Mệnh giá</th><th>Số tờ</th><th>Thành tiền</th></tr></thead>
              <tbody>{DENOMS.map((v) => {
                const c = d.denoms[String(v)] || 0
                return (
                  <tr key={v}>
                    <td className="num">{num(v)}</td>
                    <td className="num"><input className="input cf-n" inputMode="numeric" aria-label={`Số tờ ${num(v)}`} value={d.denoms[String(v)] ?? ''} onChange={(e) => setCount(v, e.target.value)} onFocus={(e) => e.target.select()} /></td>
                    <td className="num">{c ? num(c * v) : ''}</td>
                  </tr>
                )
              })}</tbody>
              <tfoot><tr><th>Tổng tiền</th><th className="num">{sheets ? `${num(sheets)} tờ` : ''}</th><th className="num">{num(total)}</th></tr></tfoot>
            </table>
            <div className={`cf-check ${!total ? '' : diff === 0 ? 'ok' : 'bad'}`}>
              {!total ? 'Nhập số tờ để kiểm tra' : diff === 0 ? '✓ Khớp số phải nộp' : `Lệch ${diff > 0 ? '+' : ''}${num(diff)}đ so với số phải nộp`}
            </div>
            {total > 0 && <p className="mem-caption cf-words">{moneyWords(total)}</p>}
          </div>
        </div>
        {diff !== 0 && total > 0 && <input className="input" placeholder="Lý do lệch (bắt buộc)" aria-label="Lý do lệch" value={d.diff_reason} onChange={(e) => set({ diff_reason: e.target.value })} />}
        {err && <p className="mem-caption" style={{ color: '#b3261e' }}>{err}</p>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <span className="mem-caption" style={{ marginRight: 'auto' }}>{branchName}</span>
          <button className="mem-btn" onClick={() => onPrint({ ...d, amount: total })} disabled={!total}>In phiếu A5</button>
          <button className="mem-btn mem-btn-primary" onClick={save} disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu phiếu'}</button>
        </div>
      </div>
    </Modal>
  )
}

/* ---------- Xác nhận nộp: các ngày trong kỳ chuyển thành đã nộp ---------- */
function ConfirmForm({ slip, onClose, onDone }: { slip: CashHandover; onClose: () => void; onDone: (dest: 'bank' | 'advance', note: string) => Promise<void> }) {
  const [dest, setDest] = useState<'bank' | 'advance'>('bank')
  const [note, setNote] = useState('')
  return (
    <Modal title={`Xác nhận nộp phiếu ${slip.slip_no}`} onClose={onClose}>
      <div className="stack">
        <div className="cf-expected"><span>{dm(slip.period_from)}–{vnDate(slip.period_to)} · theo số tờ</span><b>{money(slip.amount)}</b></div>
        <p className="mem-caption">Ghi nơi tiền đi tiếp. Xác nhận xong, các ngày trong kỳ chuyển thành đã nộp.</p>
        <div className="seg" role="tablist">
          {(['bank', 'advance'] as const).map((k) => <button key={k} className={dest === k ? 'on' : ''} aria-selected={dest === k} onClick={() => setDest(k)}>{DEST[k]}</button>)}
        </div>
        <input className="input" placeholder={dest === 'bank' ? 'Mã giao dịch / ngân hàng' : 'Người nhận tạm ứng'} value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="mem-btn" onClick={onClose}>Đóng</button>
          <button className="mem-btn mem-btn-primary" onClick={() => onDone(dest, note.trim())}>Xác nhận đã nộp</button>
        </div>
      </div>
    </Modal>
  )
}

/* ---------- In phiếu A5 theo mẫu công ty ---------- */
function PrintSlip({ slip, branchName, onDone }: { slip: HandoverDraft; branchName: string; onDone: () => void }) {
  const [y, m, dd] = slip.handover_date.split('-')
  const addr = addressOf(branchName)
  const row = (label: string, v: string) => <tr><th>{label}</th><td>{v}</td></tr>
  const go = () => { window.print() }
  return (
    <>
      <Modal title="Xem trước phiếu nộp tiền (A5 ngang)" onClose={onDone} wide>
        <div className="stack">
          <div className="a5-preview"><SlipSheet /></div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="mem-btn" onClick={onDone}>Đóng</button>
            <button className="mem-btn mem-btn-primary" onClick={go}>In</button>
          </div>
        </div>
      </Modal>
      {createPortal(<div className="print-only"><SlipSheet /></div>, document.body)}
    </>
  )
  function SlipSheet() {
    return (
      <div className="a5-slip">
        <div className="a5-top">
          <div>
            <b>CÔNG TY TNHH MỀM NGON</b>
            <div><b>CHI NHÁNH:</b> {branchName.toUpperCase()}</div>
            <div><b>Địa chỉ:</b> {addr || '…………………………………………'}</div>
          </div>
          <div className="a5-title">
            <h2>PHIẾU NỘP TIỀN</h2>
            <div>Ngày {dd} tháng {m} năm {y}</div>
            <div>Số: {slip.slip_no}</div>
          </div>
        </div>
        <div className="a5-body">
          <table className="a5-info"><tbody>
            {row('Người nộp tiền:', slip.payer_name)}{row('Số điện thoại:', slip.payer_phone)}{row('Chức vụ:', slip.payer_role)}
            <tr className="a5-gap"><td colSpan={2} /></tr>
            {row('Người nhận tiền:', slip.receiver_name)}{row('Số điện thoại:', slip.receiver_phone)}{row('Chức vụ:', slip.receiver_role)}
            <tr className="a5-gap"><td colSpan={2} /></tr>
            {row('Nội dung:', slip.content)}{row('Số tiền:', `${num(slip.amount)} đ`)}
            <tr><th><i>(Viết bằng chữ):</i></th><td>{moneyWords(slip.amount)}</td></tr>
          </tbody></table>
          <table className="a5-denoms">
            <thead><tr><th colSpan={3} className="a5-head">BẢNG KÊ NỘP TIỀN</th></tr><tr><th>Mệnh giá</th><th>Số tờ</th><th>Thành tiền</th></tr></thead>
            <tbody>{DENOMS.map((v) => { const c = slip.denoms[String(v)] || 0; return <tr key={v}><td>{num(v)}</td><td>{c || ''}</td><td>{c ? num(c * v) : ''}</td></tr> })}</tbody>
            <tfoot><tr><th>Tổng tiền</th><td>{sheetCount(slip.denoms) || ''}</td><td>{num(denomTotal(slip.denoms))}</td></tr></tfoot>
          </table>
        </div>
        <div className="a5-sign">
          {['Người nộp tiền', 'Người nhận tiền', 'Kế toán trưởng', 'Thủ quỹ', 'Giám đốc'].map((t, i) => (
            <div key={t}><b>{t}</b><i>(Ký, họ tên{i === 4 ? ', đóng dấu' : ''})</i></div>
          ))}
        </div>
      </div>
    )
  }
}
