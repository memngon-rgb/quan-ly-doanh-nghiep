import { useEffect, useRef, useState } from 'react'
import { addDays, monthRange, pad, shiftMonth, today, vnDate } from './format'

export interface Range { from: string; to: string }

/** Năm chọn được: 10 năm trước đến 10 năm sau năm nay */
const YEAR_SPAN = 10
export function yearOptions(): number[] {
  const y = Number(today().slice(0, 4))
  return Array.from({ length: YEAR_SPAN * 2 + 1 }, (_, i) => y - YEAR_SPAN + i)
}
const clampYm = (ym: string) => {
  const ys = yearOptions()
  const lo = `${ys[0]}-01`, hi = `${ys[ys.length - 1]}-12`
  return ym < lo ? lo : ym > hi ? hi : ym
}

/** Hai ô chọn Tháng và Năm (yyyy-mm). */
export function MonthYearSelect({ value, onChange }: { value: string; onChange: (ym: string) => void }) {
  const [y, m] = value.split('-')
  const ys = yearOptions()
  if (!ys.includes(Number(y))) ys.push(Number(y))
  return (
    <span className="ym-sel">
      <select className="input" aria-label="Tháng" value={m} onChange={(e) => onChange(`${y}-${e.target.value}`)}>
        {Array.from({ length: 12 }, (_, i) => <option key={i} value={pad(i + 1)}>Tháng {i + 1}</option>)}
      </select>
      <select className="input" aria-label="Năm" value={Number(y)} onChange={(e) => onChange(`${e.target.value}-${m}`)}>
        {ys.sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
    </span>
  )
}

/** Thanh chọn tháng: ‹ [Tháng][Năm] ›, trong khoảng 10 năm trước và sau năm nay. */
export function MonthNav({ value, onChange }: { value: string; onChange: (ym: string) => void }) {
  const go = (ym: string) => onChange(clampYm(ym))
  const ys = yearOptions()
  return (
    <span className="ym-nav">
      <button type="button" className="mem-btn mem-btn-sm" onClick={() => go(shiftMonth(value, -1))} disabled={value <= `${ys[0]}-01`} aria-label="Tháng trước">‹</button>
      <MonthYearSelect value={value} onChange={go} />
      <button type="button" className="mem-btn mem-btn-sm" onClick={() => go(shiftMonth(value, 1))} disabled={value >= `${ys[ys.length - 1]}-12`} aria-label="Tháng sau">›</button>
    </span>
  )
}

const KEY = 'qltc-range'

/** Dạng lưu: thêm ngày lưu để biết khoảng có đang "tính đến hôm nay" hay không */
interface Saved extends Range { savedOn?: string }

const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)

/**
 * Khoảng đã lưu từ hôm trước thì trượt theo ngày, để số liệu mới (D5 về sáng hôm sau) tự hiện:
 * - Khoảng kết thúc đúng ngày lưu (Hôm nay, 7 ngày, từ đầu tháng đến hôm nay…) → kéo ngày cuối đến hôm nay,
 *   khoảng đúng 1 ngày thì dời cả hai đầu (Hôm qua cũng dời theo); nếu bắt đầu từ ngày 1 của tháng cũ thì sang ngày 1 tháng mới.
 * - Bản lưu kiểu cũ (không có ngày lưu) mà ngày cuối nằm trong tháng này nhưng trước hôm nay → kéo đến hôm nay.
 * - Khoảng chọn hẳn trong quá khứ (vd tháng trước) thì giữ nguyên.
 */
export function rollRange(v: Saved, t: string): Range {
  const { from, to, savedOn } = v
  if (to >= t) return { from, to }
  if (!savedOn) return to.slice(0, 7) === t.slice(0, 7) ? { from, to: t } : { from, to }
  if (savedOn >= t) return { from, to }
  // "Hôm qua" (xem D5 ngày trước) → luôn là hôm qua của ngày mở
  if (from === to && to === addDays(savedOn, -1)) { const y = addDays(t, -1); return { from: y, to: y } }
  if (to < savedOn) return { from, to }
  if (from === to) return { from: t, to: t }
  const monthStart = `${savedOn.slice(0, 7)}-01`
  const newFrom = from === monthStart && t.slice(0, 7) !== savedOn.slice(0, 7) ? `${t.slice(0, 7)}-01` : from
  return { from: newFrom, to: t }
}

function loadRange(): Range {
  const t = today()
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null
    if (v && isDay(v.from) && isDay(v.to) && v.from <= v.to) return rollRange(v, t)
  } catch { /* dùng mặc định */ }
  return { from: `${t.slice(0, 7)}-01`, to: t }
}

/** Khoảng ngày đang xem, nhớ lại giữa các trang và các lần mở app. Mặc định: từ đầu tháng đến hôm nay. */
export function useDateRange(): [Range, (r: Range) => void] {
  const [range, setRange] = useState<Range>(loadRange)
  const set = (r: Range) => {
    setRange(r)
    try { localStorage.setItem(KEY, JSON.stringify({ ...r, savedOn: today() } satisfies Saved)) } catch { /* bỏ qua */ }
  }
  // Tab để mở qua đêm: quay lại tab thì trượt khoảng theo ngày mới
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState !== 'visible') return
      const r = loadRange()
      setRange((cur) => (cur.from === r.from && cur.to === r.to ? cur : r))
    }
    document.addEventListener('visibilitychange', onShow)
    return () => document.removeEventListener('visibilitychange', onShow)
  }, [])
  return [range, set]
}

const PRESETS: { label: string; get: () => Range }[] = [
  { label: 'Hôm nay', get: () => ({ from: today(), to: today() }) },
  { label: 'Hôm qua', get: () => ({ from: addDays(today(), -1), to: addDays(today(), -1) }) },
  { label: '7 ngày trước', get: () => ({ from: addDays(today(), -6), to: today() }) },
  { label: 'Tháng này', get: () => ({ from: `${today().slice(0, 7)}-01`, to: monthRange(today().slice(0, 7)).to }) },
  { label: 'Tháng trước', get: () => { const m = shiftMonth(today().slice(0, 7), -1); return { from: monthRange(m).from, to: monthRange(m).to } } },
]

const WEEK = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']

function Month({ ym, pick, value, onPick }: { ym: string; pick: string | null; value: Range; onPick: (d: string) => void }) {
  const [y, m] = ym.split('-').map(Number)
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7 // tuần bắt đầu từ thứ Hai
  const days = new Date(y, m, 0).getDate()
  const lo = pick ?? value.from
  const hi = pick ?? value.to
  return (
    <div className="drp-month">
      <div className="drp-grid">
        {WEEK.map((w) => <div key={w} className="drp-dow">{w}</div>)}
        {Array.from({ length: lead }, (_, i) => <div key={`b${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const d = `${ym}-${pad(i + 1)}`
          const edge = d === lo || d === hi
          const inside = d > lo && d < hi
          return (
            <button key={d} type="button" className={`drp-day${edge ? ' edge' : inside ? ' in' : ''}${d === today() ? ' today' : ''}`} onClick={() => onPick(d)} aria-label={vnDate(d)} aria-pressed={edge}>
              {i + 1}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Chọn khoảng ngày kiểu iPOS: lối tắt bên trái, lịch một tháng, bấm ngày đầu rồi ngày cuối. */
export function DateRangePicker({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  const [open, setOpen] = useState(false)
  const [view, setView] = useState(value.from.slice(0, 7))
  const [pick, setPick] = useState<string | null>(null)
  const [alignRight, setAlignRight] = useState(false)
  // điện thoại: dời khung lịch về sát mép trái màn hình (cách 16px) để không bị cắt
  const [shiftLeft, setShiftLeft] = useState<number | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) { setOpen(false); setPick(null) } }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); setPick(null) } }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key) }
  }, [open])

  function toggle() {
    if (!open) {
      setView(value.from.slice(0, 7))
      // Nút nằm nửa bên phải màn hình thì mở lịch về phía trái để không bị cắt mất
      const r = ref.current?.getBoundingClientRect()
      const narrow = window.innerWidth < 600
      setShiftLeft(narrow && r ? 16 - r.left : null)
      setAlignRight(!narrow && !!r && r.left + 460 > window.innerWidth)
    }
    setOpen(!open)
    setPick(null)
  }
  function apply(r: Range) {
    onChange(r)
    setOpen(false)
    setPick(null)
  }
  function onPick(d: string) {
    if (!pick) return setPick(d)
    apply(d < pick ? { from: d, to: pick } : { from: pick, to: d })
  }

  return (
    <div className="drp" ref={ref}>
      <button type="button" className="drp-btn" onClick={toggle} aria-haspopup="dialog" aria-expanded={open}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M8 3v4M16 3v4M3.5 10h17" /></svg>
        <span>{vnDate(value.from)} - {vnDate(value.to)}</span>
      </button>
      {open && (
        <div className={`drp-pop${alignRight ? ' right' : ''}`} style={shiftLeft === null ? undefined : { left: shiftLeft, right: 'auto', width: 'calc(100vw - 32px)' }} role="dialog" aria-label="Chọn khoảng ngày">
          <div className="drp-side">
            {PRESETS.map((p) => <button key={p.label} type="button" className="drp-preset" onClick={() => apply(p.get())}>{p.label}</button>)}
          </div>
          <div className="drp-cals">
            <div className="drp-nav">
              <MonthNav value={view} onChange={setView} />
            </div>
            <div className="mem-caption drp-hint">{pick ? 'Chọn ngày cuối' : 'Chọn ngày đầu'}</div>
            <div className="drp-months">
              <Month ym={view} pick={pick} value={value} onPick={onPick} />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

