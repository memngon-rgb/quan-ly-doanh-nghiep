import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../../core/auth'
import { addDays, money, monthLabel, monthRange, num, shiftMonth, thisMonth, today, vnDate } from '../../core/format'
import { ErrorBox, Loading, Modal, errText, useAsync, useToast } from '../../core/ui'
import { listShiftCloses } from '../finance/api'
import type { ShiftClose } from '../finance/types'
import { isStore } from './PhotoBits'
import { handOverSlip, handoverTableMissing, listHandovers, receiveHandover, saveHandover, type CashHandover, type HandoverDraft } from './api'
import { DENOMS, denomTotal, moneyWords, nextHandoverDate, sheetCount, type Denoms } from './cashLogic'

/** Địa chỉ in trên phiếu (theo hóa đơn POS). Chi nhánh chưa có thì để dòng chấm cho viết tay. */
const ADDRESS: Record<string, string> = { 'cửu long': '25/17/1 Cửu Long, Phường 02, Tân Bình, TP. Hồ Chí Minh' }
const addressOf = (name: string) => Object.entries(ADDRESS).find(([k]) => name.toLowerCase().includes(k))?.[1] ?? ''
const LOOKBACK = 45
const DEST: Record<string, string> = { bank: 'Nộp ngân hàng', advance: 'Tạm ứng bếp tổng' }
const dm = (s: string) => vnDate(s).slice(0, 5)
type Person = { name: string; phone: string; role: string }
/** "09:15 ngày 14/12/2026" */
const fmtStamp = (iso: string) => {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())} ngày ${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`
}
function SlipBadge({ status }: { status: CashHandover['status'] }) {
  if (status === 'received') return <span className="cf-paid">Đã nộp</span>
  if (status === 'handed') return <span className="cf-handed">Đã bàn giao</span>
  return <span className="cf-unpaid">Chưa nộp</span>
}

/** Tiền mặt thực tế của một ca (đếm két trừ tiền lẻ đầu ca, đã trừ chi) — thu ngân nhập khi chốt ca. */
const cashOf = (c: ShiftClose) => {
  const l = c.lines.find((x) => x.src === 'cash')
  return l?.actual ?? Math.max(0, c.cash_count - c.open_float)
}

/** Quỹ tiền mặt: tiền mặt sau chi nằm ở két cửa hàng, đến lịch thì lập phiếu nộp tiền, đếm số tờ. */
export default function CashFund() {
  const { branches: all, branchId, can, access } = useAuth()
  const toast = useToast()
  const branches = all.filter(isStore)
  const [brPick, setBr] = useState('')
  const br = brPick || branches.find((b) => b.id === branchId)?.id || branches[0]?.id || ''
  const branch = branches.find((b) => b.id === br)
  const now = today()
  const [ym, setYm] = useState(thisMonth())
  const mr = monthRange(ym)
  const back = addDays(now, -LOOKBACK)
  const from = mr.from < back ? mr.from : back
  const to = mr.to > now ? now : mr.to
  const shifts = useAsync(() => (br ? listShiftCloses(br, from, to) : Promise.resolve([])), [br, from, to])
  const slips = useAsync(() => (br ? listHandovers(br) : Promise.resolve([])), [br])
  const [form, setForm] = useState<HandoverDraft | null>(null)
  const [printing, setPrinting] = useState<HandoverDraft | null>(null)
  const [confirming, setConfirming] = useState<CashHandover | null>(null)
  const [handing, setHanding] = useState<CashHandover | null>(null)
  const [stamp, setStamp] = useState('')
  const openHand = (h: CashHandover) => { setStamp(fmtStamp(new Date().toISOString())); setHanding(h) }
  const canMake = can('store.close') || can('store.cash')

  const data = useMemo(() => {
    const live = (slips.data ?? []).filter((h) => h.status !== 'cancelled')
    const slipOf = (d: string) => live.find((h) => h.period_from <= d && d <= h.period_to)
    const byDay = new Map<string, { morning?: number; evening?: number }>()
    let float = 1000000
    let latest = ''
    for (const c of shifts.data ?? []) {
      const v = byDay.get(c.close_date) ?? {}
      v[c.shift] = cashOf(c)
      byDay.set(c.close_date, v)
      const k = `${c.close_date}${c.shift === 'evening' ? 1 : 0}`
      if (k > latest) { latest = k; float = c.open_float }
    }
    const totalOf = (d: string) => { const v = byDay.get(d); return (v?.morning ?? 0) + (v?.evening ?? 0) }
    const first = [...byDay.keys()].sort()[0] ?? now
    // tiền đã rời cửa hàng khi phiếu đã bàn giao cho QLVH (handed) hoặc QLVH đã nộp (received)
    const gone = (h?: CashHandover) => h?.status === 'handed' || h?.status === 'received'
    const unpaid = (d: string) => byDay.has(d) && !gone(slipOf(d))
    const rows = Array.from({ length: mr.days }, (_, i) => {
      const d = `${ym}-${String(i + 1).padStart(2, '0')}`
      const v = byDay.get(d)
      return { d, morning: v?.morning, evening: v?.evening, has: !!v, total: totalOf(d), slip: slipOf(d) }
    })
    const fund = rows.reduce((s, x) => s + x.total, 0)
    const paid = rows.filter((x) => gone(x.slip)).reduce((s, x) => s + x.total, 0)
    const waiting = rows.filter((x) => x.slip?.status === 'handed').reduce((s, x) => s + x.total, 0)
    let carry = 0
    for (let d = first; d < mr.from; d = addDays(d, 1)) if (unpaid(d)) carry += totalOf(d)
    const lastTo = live.reduce<string | null>((m, h) => (!m || h.period_to > m ? h.period_to : m), null)
    let oldest: string | null = null
    for (let d = first; d <= now; d = addDays(d, 1)) if (byDay.has(d) && !slipOf(d)) { oldest = d; break }
    // số phải nộp của một kỳ: các ngày chưa thuộc phiếu khác (phiếu đang sửa vẫn tính ngày của chính nó)
    const sumRange = (a: string, b: string, except?: string) => {
      let s = 0
      for (let d = a; d <= b; d = addDays(d, 1)) { const h = slipOf(d); if (!h || h.id === except) s += totalOf(d) }
      return s
    }
    const monthSlips = live.filter((h) => h.period_to >= mr.from && h.period_from <= mr.to)
    return { rows, fund, paid, waiting, carry, float, lastTo, oldest, sumRange, monthSlips }
  }, [shifts.data, slips.data, now, ym, mr.from, mr.to, mr.days])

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
    const seq = (slips.data ?? []).filter((h) => h.slip_no.startsWith(`${yy}-`)).length + 1
    return {
      branch_id: br, slip_no: `${yy}-${String(seq).padStart(2, '0')}`, handover_date: hd, period_from: p.from, period_to: p.to,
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
  const unpaidM = data.fund - data.paid

  return (
    <div className="stack">
      <div className="spread">
        <div className="row">
          {branches.length > 1 && <select className="input" aria-label="Cửa hàng" value={br} onChange={(e) => setBr(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
          <button className="mem-btn mem-btn-sm" onClick={() => setYm(shiftMonth(ym, -1))} aria-label="Tháng trước">‹</button>
          <b>{monthLabel(ym)}</b>
          <button className="mem-btn mem-btn-sm" onClick={() => setYm(shiftMonth(ym, 1))} aria-label="Tháng sau" disabled={ym >= thisMonth()}>›</button>
        </div>
        {canMake && <button className="mem-btn mem-btn-primary" disabled={loading || !!err} onClick={() => setForm(newSlip())}>Lập phiếu nộp tiền</button>}
      </div>

      {loading ? <Loading /> : err ? <ErrorBox error={err} retry={() => { shifts.reload(); slips.reload() }} /> : (
        <>
          {handoverTableMissing && <p className="mem-caption cf-warn">Chưa chạy migration 0036_cash_fund.sql trên Supabase nên chưa lưu được phiếu nộp tiền.</p>}
          <div className="mem-card">
            <div className="ut-sum cf-sum">
              <div><span>Quỹ tổng</span><b>{money(data.fund)}</b></div>
              <div><span>Tiền két</span><b>{money(data.float)}</b></div>
              <div><span>Đã nộp</span><b>{money(data.paid)}</b><small>{data.waiting ? `${num(data.waiting)} chờ QLVH nộp` : ''}</small></div>
              <div className="ut-total"><span>Chưa nộp</span><b>{money(unpaidM + data.carry)}</b>
                <small>{data.carry ? `gồm ${num(data.carry)} tháng trước` : ''}{data.carry && ym === thisMonth() ? ' · ' : ''}{ym === thisMonth() ? `dự kiến nộp ${vnDate(nextHandoverDate(now))}` : ''}</small>
              </div>
            </div>
          </div>

          <div className="mem-card">
            <div className="section-title">Phiếu nộp tiền</div>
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
                          {h.status === 'counted' && canMake && <button className="mem-btn mem-btn-sm mem-btn-primary" onClick={() => openHand(h)}>Xác nhận bàn giao</button>}
                          {(h.status === 'counted' || h.status === 'handed') && can('store.cash') && <button className="mem-btn mem-btn-sm mem-btn-primary" onClick={() => setConfirming(h)}>Xác nhận nộp</button>}
                        </div>
                      </td>
                    </tr>
                  )
                })}</tbody>
              </table></div>
            )}
          </div>

          <div className="mem-card">
            <div className="section-title">Tiền mặt theo ngày</div>
            <div className="table-wrap"><table className="tbl cf-tbl cf-center">
              <thead><tr><th>Ngày</th><th>Ca sáng</th><th>Ca tối</th><th>Cộng</th><th>Trạng thái</th></tr></thead>
              <tbody>{data.rows.map((x) => (
                <tr key={x.d} className={x.d > now ? 'ut-future' : undefined}>
                  <td>{dm(x.d)}</td>
                  <td className="num">{x.morning === undefined ? '' : num(x.morning)}</td>
                  <td className="num">{x.evening === undefined ? '' : num(x.evening)}</td>
                  <td className="num">{x.has ? <b>{num(x.total)}</b> : ''}</td>
                  <td>{!x.has ? '' : <SlipBadge status={x.slip?.status ?? 'counted'} />}</td>
                </tr>
              ))}</tbody>
            </table></div>
          </div>
        </>
      )}

      {form && (
        <SlipForm draft={form} people={people} branchName={branch?.name ?? ''} sumRange={data.sumRange} onClose={() => setForm(null)}
          onPrint={(d) => setPrinting(d)}
          onSave={async (d) => {
            await saveHandover(d)
            toast(`Đã lưu phiếu ${d.slip_no}.`)
            setForm(null)
            slips.reload()
          }} />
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
                try { await handOverSlip(handing.id); toast(`Đã bàn giao phiếu ${handing.slip_no}.`); setHanding(null); slips.reload() } catch (e) { toast(errText(e), true) }
              }}>Xác nhận đã bàn giao</button>
            </div>
          </div>
        </Modal>
      )}
      {confirming && (
        <ConfirmForm slip={confirming} onClose={() => setConfirming(null)} onDone={async (dest, note) => {
          try { await receiveHandover(confirming.id, dest, note); toast(`Đã xác nhận nộp phiếu ${confirming.slip_no}.`); setConfirming(null); slips.reload() } catch (e) { toast(errText(e), true) }
        }} />
      )}
      {printing && <PrintSlip slip={printing} branchName={branch?.name ?? ''} onDone={() => setPrinting(null)} />}
    </div>
  )
}

/* ---------- Phiếu nộp tiền: nhập người nộp, người nhận, đếm số tờ ---------- */
function SlipForm({ draft, people, branchName, sumRange, onClose, onSave, onPrint }: {
  draft: HandoverDraft; people: Map<string, Person>; branchName: string; sumRange: (a: string, b: string, except?: string) => number
  onClose: () => void; onSave: (d: HandoverDraft) => Promise<void>; onPrint: (d: HandoverDraft) => void
}) {
  const [d, setD] = useState<HandoverDraft>(draft)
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
