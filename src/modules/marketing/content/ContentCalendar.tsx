import { useMemo, useState } from 'react'
import { addDays, monthRange, shiftMonth } from '../../../core/format'
import { CHANNELS, dayLabel, STATUS_LABEL, type Channel, type Content } from './logic'

const WEEK = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
const ORDER = Object.keys(CHANNELS) as Channel[]

/** Các ngày hiện trên lịch tháng: đủ tuần, bắt đầu từ thứ Hai. */
function monthDays(ym: string): string[] {
  const { from, days } = monthRange(ym)
  const [y, m] = ym.split('-').map(Number)
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7
  return Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, i) => addDays(from, i - lead))
}

/** Lịch tháng kiểu Apple Calendar. Máy tính: kéo bài sang ngày khác. Điện thoại: chấm màu, bấm ngày để xem danh sách. */
export function ContentCalendar({ rows, today, editable, onOpen, onMove }: {
  rows: Content[]; today: string; editable: boolean; onOpen: (c: Content) => void; onMove: (c: Content, date: string) => void
}) {
  const [ym, setYm] = useState(today.slice(0, 7))
  const [day, setDay] = useState(today)
  const [off, setOff] = useState<Channel[]>([])
  const [over, setOver] = useState('')
  const byDay = useMemo(() => {
    const m = new Map<string, Content[]>()
    for (const c of rows) if (c.status !== 'bo' && !off.includes(c.channel)) m.set(c.publish_date, [...(m.get(c.publish_date) ?? []), c])
    for (const l of m.values()) l.sort((a, b) => ORDER.indexOf(a.channel) - ORDER.indexOf(b.channel) || a.code - b.code)
    return m
  }, [rows, off])
  const go = (next: string) => { setYm(next); setDay(next === today.slice(0, 7) ? today : `${next}-01`) }
  const list = byDay.get(day) ?? []
  const [y, m] = ym.split('-').map(Number)

  return (
    <div className="cal">
      <div className="cal-head">
        <h2>Tháng {m} <span>{y}</span></h2>
        <div>
          <button type="button" aria-label="Tháng trước" onClick={() => go(shiftMonth(ym, -1))}>‹</button>
          <button type="button" className="cal-now" onClick={() => go(today.slice(0, 7))}>Hôm nay</button>
          <button type="button" aria-label="Tháng sau" onClick={() => go(shiftMonth(ym, 1))}>›</button>
        </div>
      </div>
      <div className="cal-keys">{ORDER.map((k) => (
        <button key={k} type="button" aria-pressed={!off.includes(k)} onClick={() => setOff((o) => (o.includes(k) ? o.filter((x) => x !== k) : [...o, k]))}>
          <i style={{ background: CHANNELS[k].color }} />{CHANNELS[k].label}
        </button>
      ))}</div>
      <div className="cal-grid">
        {WEEK.map((w) => <div key={w} className="cal-dow">{w}</div>)}
        {monthDays(ym).map((d) => {
          const items = byDay.get(d) ?? []
          return (
            <div key={d} className={`cal-day${d.slice(0, 7) !== ym ? ' out' : ''}${d === day ? ' sel' : ''}${d === today ? ' today' : ''}${d === over ? ' over' : ''}`}
              onClick={() => setDay(d)}
              onDragOver={(e) => { if (editable) { e.preventDefault(); setOver(d) } }}
              onDragLeave={() => setOver('')}
              onDrop={(e) => { e.preventDefault(); setOver(''); const c = rows.find((x) => x.id === e.dataTransfer.getData('text/plain')); if (c && c.publish_date !== d) onMove(c, d) }}>
              <button type="button" className="cal-num" aria-pressed={d === day} aria-label={`${dayLabel(d, today)}, ${items.length} bài`}>{Number(d.slice(8))}</button>
              <div className="cal-dots">{[...new Set(items.map((c) => c.channel))].map((k) => <i key={k} style={{ background: CHANNELS[k].color }} />)}</div>
              <div className="cal-pills">
                {items.slice(0, 4).map((c) => (
                  <button key={c.id} type="button" draggable={editable} title={c.idea} className={c.status === 'cho_duyet' || c.status === 'can_sua' ? 'wait' : ''}
                    style={{ '--c': CHANNELS[c.channel].color } as React.CSSProperties}
                    onDragStart={(e) => e.dataTransfer.setData('text/plain', c.id)} onClick={() => onOpen(c)}>{c.idea}</button>
                ))}
                {items.length > 4 && <small>{items.length - 4} bài nữa</small>}
              </div>
            </div>
          )
        })}
      </div>
      <section className="cal-list">
        <h3>{dayLabel(day, today)}</h3>
        {list.length ? list.map((c) => (
          <button key={c.id} type="button" onClick={() => onOpen(c)}>
            <i style={{ background: CHANNELS[c.channel].color }} /><div><strong>{c.idea}</strong><span>{CHANNELS[c.channel].label} · {STATUS_LABEL[c.status]}</span></div>
          </button>
        )) : <p>Không có bài</p>}
      </section>
    </div>
  )
}
