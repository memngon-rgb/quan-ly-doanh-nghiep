import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../core/auth'
import { ErrorBox, Loading, MoneyInput, errText, useAsync, useToast } from '../../core/ui'
import { money, num, today, vnDate } from '../../core/format'
import { DateRangePicker, type Range } from '../../core/DateRange'
import { checkShiftClose, listRates, listShiftCloses, listShiftHistory, saveShiftClose } from '../finance/api'
import type { CancelItem, CashItem, ShiftClose, ShiftHistory, ShiftLine, SlipSales } from '../finance/types'
import { clearDraft, readDraft, writeDraft } from '../../core/draft'
import { isStore } from './PhotoBits'
import { shiftDiff } from './shiftDiff'

const SRCS: { src: string; label: string; hint: string }[] = [
  { src: 'cash', label: 'Tiền mặt', hint: '' },
  { src: 'momo', label: 'MoMo', hint: '' },
  { src: 'transfer', label: 'Chuyển khoản', hint: '' },
  { src: 'grab', label: 'Grab', hint: 'gõ số chưa trừ' },
  { src: 'shopee', label: 'ShopeeFood', hint: '' },
  { src: 'be', label: 'Be', hint: '' },
  { src: 'gsm', label: 'Xanh SM', hint: '' },
]
const DEFAULT_RATES: Record<string, number> = { grab: 0.24538 }
const SHIFT_LABEL = { morning: 'Ca sáng', evening: 'Ca tối' } as const

type Draft = { pos: number; app: number }
type Vals = {
  d: Record<string, Draft>; reasons: Record<string, string>; openFloat: number
  exp: CashItem[]; inc: CashItem[]; cancels: CancelItem[]; sales: Record<'counter' | 'app', SlipSales>
}
type ShiftDraft = { base: string | null; vals: Vals }
const snapOf = (v: Vals) => JSON.stringify([v.d, v.reasons, v.openFloat, v.exp, v.inc, v.cancels, v.sales])

const NO_SALES: SlipSales = { gross: 0, discount: 0, commission: 0, vat: 0, bills: 0 }
const SLIPS = [['counter', 'Máy quầy'], ['app', 'Máy app']] as const
const SALE_ROWS: { key: keyof SlipSales; label: string }[] = [
  { key: 'gross', label: 'Gross' },
  { key: 'discount', label: 'Giảm giá' },
  { key: 'commission', label: 'Hoa hồng' },
  { key: 'vat', label: 'VAT' },
  { key: 'bills', label: 'Số hóa đơn' },
]
const netOf = (v: SlipSales) => v.gross - v.discount - v.commission

export default function ShiftCloseForm() {
  const { branches, branchId, can, access } = useAuth()
  const toast = useToast()
  const stores = useMemo(() => branches.filter(isStore), [branches])
  const [branch, setBranch] = useState(branchId && stores.some((s) => s.id === branchId) ? branchId : stores[0]?.id ?? '')
  // một ngày: nhập/xem ca; nhiều ngày (tháng này, 7 ngày…): bảng các ca đã chốt
  const [range, setRange] = useState<Range>({ from: today(), to: today() })
  const date = range.from
  const single = range.from === range.to
  const pickRange = (r: Range) => setRange(r.from === r.to && r.from > today() ? { from: today(), to: today() } : r)
  const [shift, setShift] = useState<'morning' | 'evening'>(new Date().getHours() < 15 ? 'morning' : 'evening')
  const rates = useAsync(listRates, [])
  const list = useAsync(() => (branch ? listShiftCloses(branch, range.from, range.to > today() ? today() : range.to) : Promise.resolve([] as ShiftClose[])), [branch, range.from, range.to])
  const [d, setD] = useState<Record<string, Draft>>({})
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const [openFloat, setOpenFloat] = useState(1000000)
  const [exp, setExp] = useState<CashItem[]>([])
  const [inc, setInc] = useState<CashItem[]>([])
  const [cancels, setCancels] = useState<CancelItem[]>([])
  const [busy, setBusy] = useState(false)
  const [sales, setSales] = useState<Record<'counter' | 'app', SlipSales>>({ counter: NO_SALES, app: NO_SALES })

  const existing = single ? list.data?.find((c) => c.shift === shift) ?? null : null
  const history = useAsync(() => (single && (can('store.check') || can('store.close')) ? listShiftHistory((list.data ?? []).map((c) => c.id)) : Promise.resolve([] as ShiftHistory[])), [list.data])
  // Ca đã chốt chỉ để xem; bấm Chỉnh sửa mới mở ô
  const [editing, setEditing] = useState(false)
  useEffect(() => setEditing(false), [branch, date, shift])
  const readOnly = list.loading || (!!existing && !editing)
  // Nháp số đang nhập dở của ca này (mất trang khi chuyển app trên điện thoại vẫn còn)
  const draftKey = `shift:${access?.profile.id ?? ''}:${branch}:${date}:${shift}`
  const loaded = useRef<{ key: string; snap: string } | null>(null)
  const vals: Vals = { d, reasons, openFloat, exp, inc, cancels, sales }
  // Đặt trước effect nạp ca: lúc vừa đổi ca/ngày, state còn là số của ca cũ thì không được ghi sang ca mới
  useEffect(() => {
    if (readOnly || !single || loaded.current?.key !== draftKey) return
    const snap = snapOf(vals)
    if (snap === loaded.current.snap) clearDraft(draftKey)
    else writeDraft<ShiftDraft>(draftKey, { base: existing?.id ?? null, vals })
  }) // eslint-disable-line react-hooks/exhaustive-deps

  function load(useDraft = true) {
    const x: Record<string, Draft> = {}
    const rs: Record<string, string> = {}
    for (const l of existing?.lines ?? []) { x[l.src] = { pos: l.pos, app: l.app ?? 0 }; rs[l.src] = l.reason }
    const v: Vals = {
      d: x, reasons: rs,
      sales: { counter: { ...NO_SALES, ...existing?.sales?.counter }, app: { ...NO_SALES, ...existing?.sales?.app } },
      openFloat: existing?.open_float ?? 1000000,
      exp: existing?.expenses ?? [], inc: existing?.other_income ?? [], cancels: existing?.cancels ?? [],
    }
    loaded.current = { key: draftKey, snap: snapOf(v) }
    const saved = useDraft ? readDraft<ShiftDraft>(draftKey) : null
    // nháp lập trên đúng bản ca này (ca mới, hoặc đang sửa ca đã chốt mà chưa ai lưu khác đi)
    const use = saved && saved.base === (existing?.id ?? null) ? saved.vals : v
    if (saved && use !== saved.vals) clearDraft(draftKey)
    setD(use.d); setReasons(use.reasons); setSales(use.sales); setOpenFloat(use.openFloat)
    setExp(use.exp); setInc(use.inc); setCancels(use.cancels)
    if (existing && use !== v) setEditing(true)
  }
  useEffect(() => {
    if (!list.loading) load()
  }, [existing?.id, existing?.shift, list.loading, branch, date, shift]) // eslint-disable-line react-hooks/exhaustive-deps

  const rateOf = (src: string) => {
    const r = (rates.data ?? []).find((x) => x.source === src && x.effective_from <= date)
    return r ? r.rate : DEFAULT_RATES[src] ?? 0
  }
  const expSum = exp.reduce((s, x) => s + x.amount, 0)
  const incSum = inc.reduce((s, x) => s + x.amount, 0)

  /** Thực tế của riêng ca này + số dự kiến theo POS */
  const calc = (src: string) => {
    const v = d[src] ?? { pos: 0, app: 0 }
    const entered = v.app > 0 || v.pos > 0
    // app = tổng tiền đếm trong két; thực thu của ca = đếm được - số dư đầu ca
    if (src === 'cash') return { entered, actual: v.app > 0 ? v.app - openFloat : 0, expected: v.pos - expSum + incSum }
    if (src === 'grab') return { entered, actual: Math.round(v.app * (1 - rateOf('grab'))), expected: v.pos }
    return { entered, actual: v.app, expected: v.pos }
  }
  const diffOf = (src: string) => { const c = calc(src); return c.actual - c.expected }

  const setField = (src: string, k: keyof Draft, n: number) => setD((p) => ({ ...p, [src]: { ...(p[src] ?? { pos: 0, app: 0 }), [k]: n } }))
  const counted = d.cash?.app ?? 0
  const cashDue = openFloat + calc('cash').expected
  const offLines = SRCS.filter((s) => calc(s.src).entered && diffOf(s.src) !== 0 && (s.src !== 'cash' || counted > 0))
  const missingReason = offLines.filter((s) => !(reasons[s.src] ?? '').trim())
  const anyEntered = SRCS.some((s) => calc(s.src).entered)

  const total: SlipSales = { ...NO_SALES }
  for (const [k] of SLIPS) for (const r of SALE_ROWS) total[r.key] += sales[k][r.key]
  const avg = (v: SlipSales) => (v.bills ? num(Math.round(netOf(v) / v.bills)) : '–')

  async function submit() {
    if (!branch) return toast('Chọn cửa hàng trước.', true)
    if (!anyEntered) return toast('Chưa nhập số nào.', true)
    if (calc('cash').entered && !counted) return toast('Chưa nhập số tiền đếm trong két.', true)
    if (missingReason.length) return toast(`Còn ${missingReason.length} dòng lệch chưa ghi lý do: ${missingReason.map((s) => s.label).join(', ')}.`, true)
    setBusy(true)
    try {
      const lines: ShiftLine[] = SRCS.filter((s) => calc(s.src).entered || existing?.lines.some((l) => l.src === s.src)).map((s) => {
        const c = calc(s.src)
        return { src: s.src, pos: d[s.src]?.pos ?? 0, app: d[s.src]?.app ?? 0, actual: Math.max(0, c.actual), reason: (reasons[s.src] ?? '').trim() }
      })
      await saveShiftClose({
        branch_id: branch, close_date: date, shift, lines, sales,
        cash_count: counted, open_float: openFloat,
        expenses: exp.filter((x) => x.amount > 0), other_income: inc.filter((x) => x.amount > 0),
        cancels: cancels.filter((x) => x.bad_no || x.good_no || x.reason), note: existing?.note ?? '', photos: existing?.photos ?? [],
      })
      toast(existing ? 'Đã lưu chỉnh sửa' : 'Đã chốt ' + SHIFT_LABEL[shift].toLowerCase())
      clearDraft(draftKey)
      loaded.current = null
      setEditing(false)
      list.reload?.()
    } catch (e) { toast(errText(e), true) } finally { setBusy(false) }
  }

  async function check(c: ShiftClose, ok: boolean) {
    try { await checkShiftClose(c.id, ok); list.reload?.() } catch (e) { toast(errText(e), true) }
  }

  if (!stores.length) return <div className="mem-card"><p className="mem-caption">Bạn chưa được gán cửa hàng nào.</p></div>
  const locked = !!existing?.checked_at && !can('finance.edit') && !can('store.check')

  return (
    <div className="stack shift-form">
      <div className="mem-card stack">
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <select className="input" value={branch} onChange={(e) => setBranch(e.target.value)} style={{ maxWidth: 240 }}>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <DateRangePicker value={range} onChange={pickRange} />
          {single && <div className="seg" role="tablist">
            {(['morning', 'evening'] as const).map((s) => <button key={s} role="tab" aria-selected={shift === s} className={shift === s ? 'on' : ''} onClick={() => setShift(s)}>{SHIFT_LABEL[s]}</button>)}
          </div>}
        </div>
        {list.error ? <ErrorBox error={list.error} /> : list.loading && <Loading />}
      </div>

      {!single ? <ShiftList rows={list.data ?? []} loading={list.loading} onOpen={(c) => { setRange({ from: c.close_date, to: c.close_date }); setShift(c.shift) }} /> : (<>
      <fieldset className="stack shift-fields" disabled={readOnly}>
      <div className="mem-card pay-grid sales-grid">
        <span className="pay-head">Doanh thu</span>
        {SLIPS.map(([k, name]) => <span key={k} className="pay-head">{name}</span>)}
        <span className="pay-head">Tổng</span>
        {SALE_ROWS.map((r) => (
          <Fragment key={r.key}>
            <b>{r.label}</b>
            {SLIPS.map(([k, name]) => (
              <label key={k}><span className="sr-only">{r.label} {name}</span><MoneyInput value={sales[k][r.key]} onChange={(n) => setSales((p) => ({ ...p, [k]: { ...p[k], [r.key]: n } }))} /></label>
            ))}
            <span className="pay-val">{num(total[r.key])}</span>
          </Fragment>
        ))}
        <b>Net<small>web tự tính</small></b>
        {SLIPS.map(([k]) => <span key={k} className="pay-val">{num(netOf(sales[k]))}</span>)}
        <span className="pay-val">{num(netOf(total))}</span>
        <span className="pay-sub">TB / hóa đơn</span>
        {SLIPS.map(([k]) => <span key={k} className="pay-val">{avg(sales[k])}</span>)}
        <span className="pay-val">{avg(total)}</span>
      </div>

      <div className="mem-card stack cash-card">
        <b>Tiền mặt</b>
        <label className="cash-row"><span>Số dư đầu ca</span><MoneyInput value={openFloat} onChange={setOpenFloat} /></label>
        <label className="cash-row"><span>Doanh thu tiền mặt<small>số trên phiếu</small></span><MoneyInput value={d.cash?.pos ?? 0} onChange={(n) => setField('cash', 'pos', n)} /></label>
        <CashList key={`chi-${branch}-${date}-${shift}`} readOnly={readOnly} title="Chi" items={exp} onChange={setExp} notePh="Lý do (vd: ship hotline)" />
        <CashList key={`thu-${branch}-${date}-${shift}`} readOnly={readOnly} title="Thu khác" hint="ngoài doanh thu" items={inc} onChange={setInc} notePh="Thu gì (vd: bán dầu, truy thu đền bù)" />
        <div className="cash-total"><span>Tiền trong két phải có</span><b>{num(cashDue)}</b></div>
        <label className="cash-row"><span>Đếm trong két<small>cả số dư đầu ca</small></span><MoneyInput value={d.cash?.app ?? 0} onChange={(n) => setField('cash', 'app', n)} /></label>
        <div className="cash-row"><span>Doanh thu tiền mặt thực tế<small>đã trừ số dư đầu ca</small></span><b className="cash-value">{counted ? num(counted - openFloat) : '–'}</b></div>
        <div className={`cash-total${!counted ? '' : diffOf('cash') === 0 ? ' ok' : ' bad'}`} role="status">
          <span>Chênh lệch</span>
          <b>{!counted ? '–' : diffOf('cash') === 0 ? 'Khớp' : diffOf('cash') < 0 ? `Thiếu ${money(-diffOf('cash'))}` : `Dư ${money(diffOf('cash'))}`}</b>
        </div>
        <label className="cash-row"><span>Giải trình</span>{readOnly ? <span className="note-text end">{reasons.cash || '–'}</span> : <input className="input" placeholder={counted > 0 && diffOf('cash') !== 0 ? 'Lý do (bắt buộc)' : 'Ghi chú'} value={reasons.cash ?? ''} onChange={(e) => setReasons((p) => ({ ...p, cash: e.target.value }))} />}</label>
      </div>

      <div className="mem-card pay-grid pay-methods">
        <span className="pay-head">Phương thức</span><span className="pay-head">POS</span><span className="pay-head">Thực tế</span>
        <span className="pay-head pay-wide">Chênh lệch</span><span className="pay-head pay-wide">Giải trình</span>
        {SRCS.filter((s) => s.src !== 'cash').map((s) => {
          const c = calc(s.src)
          const diff = c.actual - c.expected
          const off = c.entered && diff !== 0
          return (
            <Fragment key={s.src}>
              <b>{s.label}{s.hint && <small>{s.hint}</small>}{s.src === 'grab' && c.actual > 0 && <small>sau hoa hồng {money(c.actual)}</small>}</b>
              <label><span className="sr-only">{s.label} theo POS</span><MoneyInput value={d[s.src]?.pos ?? 0} onChange={(n) => setField(s.src, 'pos', n)} /></label>
              <label><span className="sr-only">{s.label} thực tế</span><MoneyInput value={d[s.src]?.app ?? 0} onChange={(n) => setField(s.src, 'app', n)} /></label>
              <span className={`pay-diff${off ? ' bad' : c.entered ? ' ok' : ' idle'}`}>{!c.entered ? '–' : !off ? 'Khớp' : diff < 0 ? `Thiếu ${money(-diff)}` : `Dư ${money(diff)}`}</span>
              <span className={`pay-why${off ? '' : ' idle'}`}>
                {readOnly ? <span className="note-text">{reasons[s.src]}</span> : <input className="input" aria-label={`Giải trình ${s.label}`} placeholder={off ? 'Lý do (bắt buộc)' : 'Ghi chú'} value={reasons[s.src] ?? ''} onChange={(e) => setReasons((p) => ({ ...p, [s.src]: e.target.value }))} />}
              </span>
            </Fragment>
          )
        })}
      </div>

      <div className="mem-card stack">
        <div className="spread">
          <b>Hủy bill, bill sai</b>
          <button className="mem-btn mem-btn-sm" onClick={() => setCancels([...cancels, { bad_no: '', bad_amount: 0, good_no: '', good_amount: 0, reason: '' }])}>+ Thêm</button>
        </div>
        {cancels.length > 0 && (
          <div className="bill-list">
            <div className="bill-row bill-head"><span className="pay-head">Bill sai</span><span className="pay-head">Số tiền</span><span className="pay-head">Bill đúng</span><span className="pay-head">Số tiền</span><span className="pay-head">Lý do</span></div>
            {cancels.map((c, i) => {
              const set = (v: Partial<CancelItem>) => setCancels(cancels.map((x, j) => (j === i ? { ...x, ...v } : x)))
              return (
                <div key={i} className="bill-row">
                  <input className="input b-bad" aria-label="Số bill sai" placeholder="Bill sai" value={c.bad_no} onChange={(e) => set({ bad_no: e.target.value })} />
                  <label className="b-bad-amt"><span className="sr-only">Số tiền bill sai</span><MoneyInput value={c.bad_amount} onChange={(n) => set({ bad_amount: n })} /></label>
                  <input className="input b-good" aria-label="Số bill đúng" placeholder="Bill đúng" value={c.good_no} onChange={(e) => set({ good_no: e.target.value })} />
                  <label className="b-good-amt"><span className="sr-only">Số tiền bill đúng</span><MoneyInput value={c.good_amount} onChange={(n) => set({ good_amount: n })} /></label>
                  {readOnly ? <span className="note-text b-why">{c.reason}</span> : <input className="input b-why" aria-label="Lý do hủy" placeholder="Lý do" value={c.reason} onChange={(e) => set({ reason: e.target.value })} />}
                  <button className="mem-btn mem-btn-sm b-del" aria-label="Xóa dòng" onClick={() => setCancels(cancels.filter((_, j) => j !== i))}>✕</button>
                </div>
              )
            })}
          </div>
        )}
      </div>

      </fieldset>

      <div className="shift-submit">
        {!readOnly && missingReason.length > 0 && <p className="mem-caption" style={{ color: '#b3261e' }}>Còn thiếu lý do: {missingReason.map((s) => s.label).join(', ')}.</p>}
        {!existing ? (
          <button className="mem-btn mem-btn-primary" disabled={busy || list.loading || !!list.error} onClick={() => void submit()}>{busy ? 'Đang lưu…' : `Chốt ${SHIFT_LABEL[shift].toLowerCase()}`}</button>
        ) : locked ? (
          <p className="mem-caption">Ca đã được kiểm, chỉ quản lý sửa được.</p>
        ) : !editing ? (
          <button key="edit" className="mem-btn mem-btn-primary" disabled={list.loading} onClick={() => setEditing(true)}>Chỉnh sửa</button>
        ) : (
          <div className="shift-actions">
            <button key="cancel" className="mem-btn" disabled={busy} onClick={() => { clearDraft(draftKey); load(false); setEditing(false) }}>Hủy sửa</button>
            <button key="save" className="mem-btn mem-btn-primary" disabled={busy || list.loading} onClick={() => void submit()}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
          </div>
        )}
      </div>

      {can('store.check') && (list.data ?? []).length > 0 && (
        <div className="mem-card stack">
          <b>Kiểm ca ngày {vnDate(date)}</b>
          {!!history.error && <p className="mem-caption">Chưa đọc được lịch sử sửa.</p>}
          {(list.data ?? []).map((c) => (
            <div key={c.id} className="stack" style={{ gap: 6 }}>
              <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                <span>{SHIFT_LABEL[c.shift]} · {c.lines.filter((l) => (l.actual ?? 0) - 0 !== 0).length} phương thức · {c.lines.some((l) => l.reason) ? 'có lệch, xem lý do' : 'không lệch'}</span>
                <button className="mem-btn mem-btn-sm" onClick={() => void check(c, !c.checked_at)}>{c.checked_at ? 'Bỏ dấu đã kiểm' : 'Đã kiểm'}</button>
              </div>
              <History now={c} rows={(history.data ?? []).filter((h) => h.shift_id === c.id)} />
            </div>
          ))}
        </div>
      )}

      {existing && !can('store.check') && (history.data ?? []).some((h) => h.shift_id === existing.id) && (
        <div className="mem-card">
          <History now={existing} rows={(history.data ?? []).filter((h) => h.shift_id === existing.id)} />
        </div>
      )}
      </>)}
    </div>
  )
}

/** Số dự kiến của một dòng: tiền mặt theo POS trừ chi, cộng thu khác trong ca; các dòng khác theo POS */
const expectedOf = (c: ShiftClose, l: ShiftLine) =>
  l.src === 'cash' ? l.pos - c.expenses.reduce((s, x) => s + x.amount, 0) + c.other_income.reduce((s, x) => s + x.amount, 0) : l.pos

/** Các ca đã chốt trong khoảng ngày; bấm một dòng để mở ca đó */
function ShiftList({ rows, loading, onOpen }: { rows: ShiftClose[]; loading: boolean; onOpen: (c: ShiftClose) => void }) {
  if (loading) return null
  const list = [...rows].sort((a, b) => (a.close_date + (a.shift === 'evening' ? 1 : 0)).localeCompare(b.close_date + (b.shift === 'evening' ? 1 : 0)))
  const sum = (c: ShiftClose, f: (l: ShiftLine) => boolean) => c.lines.filter(f).reduce((s, l) => s + (l.actual ?? 0), 0)
  const diff = (c: ShiftClose) => c.lines.reduce((s, l) => s + (l.actual ?? 0) - expectedOf(c, l), 0)
  const tot = { cash: 0, other: 0, diff: 0 }
  for (const c of list) { tot.cash += sum(c, (l) => l.src === 'cash'); tot.other += sum(c, (l) => l.src !== 'cash'); tot.diff += diff(c) }
  return (
    <div className="mem-card">
      <div className="section-title">Các ca đã chốt</div>
      {!list.length ? <p className="mem-caption">Chưa có ca nào đã chốt trong khoảng này.</p> : (
        <div className="table-wrap"><table className="tbl cf-tbl cf-center sc-list">
          <thead><tr><th>Ngày</th><th>Ca</th><th>Tiền mặt</th><th>Không tiền mặt</th><th>Tổng thực thu</th><th>Chênh lệch</th><th>Kiểm</th></tr></thead>
          <tbody>{list.map((c) => {
            const cash = sum(c, (l) => l.src === 'cash'); const other = sum(c, (l) => l.src !== 'cash'); const d = diff(c)
            return (
              <tr key={c.id} onClick={() => onOpen(c)}>
                <td>{vnDate(c.close_date)}</td>
                <td>{SHIFT_LABEL[c.shift]}</td>
                <td className="num">{num(cash)}</td>
                <td className="num">{num(other)}</td>
                <td className="num"><b>{num(cash + other)}</b></td>
                <td className={`num ${d ? 'cf-bad' : ''}`}>{d ? num(d) : '—'}</td>
                <td>{c.checked_at ? 'Đã kiểm' : ''}</td>
              </tr>
            )
          })}</tbody>
          <tfoot><tr><th colSpan={2}>Tổng {list.length} ca</th><th className="num">{num(tot.cash)}</th><th className="num">{num(tot.other)}</th><th className="num">{num(tot.cash + tot.other)}</th><th className="num">{tot.diff ? num(tot.diff) : '—'}</th><th /></tr></tfoot>
        </table></div>
      )}
    </div>
  )
}

/** Các lần sửa của một ca: mỗi lần so bản cũ với bản ngay sau nó */
function History({ now, rows }: { now: ShiftClose; rows: ShiftHistory[] }) {
  if (!rows.length) return null
  return (
    <details className="shift-history">
      <summary>Đã sửa {rows.length} lần</summary>
      {rows.map((h, i) => (
        <div key={h.id}>
          <b>{new Date(h.changed_at).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })} · {h.changed_by_name || 'Không rõ'}</b>
          {shiftDiff(h.before, rows[i + 1]?.before ?? now).map((x) => (
            <div key={x.label} className="shift-change"><span>{x.label}</span><span>{x.from}</span><span>→</span><span>{x.to}</span></div>
          ))}
        </div>
      ))}
    </details>
  )
}

function CashList({ title, hint, items, onChange, notePh, readOnly }: { readOnly: boolean; title: string; hint?: string; items: CashItem[]; onChange: (x: CashItem[]) => void; notePh: string }) {
  const sum = items.reduce((t, x) => t + x.amount, 0)
  // Dùng details để vẫn mở xem được khi ca đang khóa ô
  return (
    <details className="cash-group">
      <summary className="cash-row">
        <span>{title}<em aria-hidden="true" /><small>{items.length ? `${items.length} khoản` : hint ?? 'chưa có'}</small></span>
        <b className="cash-value">{num(sum)}</b>
      </summary>
      <div className="stack" style={{ gap: 8 }}>
        {items.map((x, i) => (
          <div key={i} className="cash-item">
            <MoneyInput value={x.amount} onChange={(n) => onChange(items.map((y, j) => (j === i ? { ...y, amount: n } : y)))} />
            {readOnly ? <span className="note-text">{x.note}</span> : <input className="input" placeholder={notePh} value={x.note} onChange={(e) => onChange(items.map((y, j) => (j === i ? { ...y, note: e.target.value } : y)))} />}
            <button className="mem-btn mem-btn-sm" onClick={() => onChange(items.filter((_, j) => j !== i))}>Xóa</button>
          </div>
        ))}
        {!readOnly && <button className="mem-btn mem-btn-sm cash-add" onClick={() => onChange([...items, { amount: 0, note: '' }])}>+ Thêm khoản {title.toLowerCase()}</button>}
      </div>
    </details>
  )
}

