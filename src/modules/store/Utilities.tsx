import { Fragment, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../core/auth'
import { pickBranch } from '../../core/BranchSelect'
import { MonthNav } from '../../core/DateRange'
import { addDays, monthLabel, monthRange, money, shiftMonth, thisMonth, today, vnDate } from '../../core/format'
import { ErrorBox, Loading, Modal, MoneyInput, errText, useAsync, useToast } from '../../core/ui'
import { isStore } from './PhotoBits'
import { listMeterHistory, listMeters, listUtilityMonths, saveMeter, saveUtilityMonth, type Meter, type MeterHistory, type UtilityMonth } from './api'
import { dailyUse } from './utility'

/** Chưa có hóa đơn nào thì tạm dùng đơn giá điện bình quân (đã gồm VAT) theo hóa đơn EVN 2026 của các cửa hàng. */
const DEFAULT_KWH_PRICE = 3870

type Key = 'electric' | 'water'
const KEYS: { k: Key; label: string; unit: string }[] = [{ k: 'electric', label: 'Điện', unit: 'kWh' }, { k: 'water', label: 'Nước', unit: 'm³' }]
const nf = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })
const f2 = (n: number) => nf.format(n)
const nf1 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 })
const f1 = (n: number) => nf1.format(n)
// bảng theo ngày: điện số nguyên, nước luôn 2 chữ số lẻ để dấu phẩy thẳng cột
const nfE = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 })
const nfW = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const fk = (k: Key, n: number) => (k === 'electric' ? nfE : nfW).format(n)
const fv = (n: number | null | undefined) => (n == null ? '—' : f2(n))
const parse = (s: string): number | null => (s.trim() === '' ? null : Number(s.replace(/\s/g, '').replace(',', '.')))
const gap = (a: string, b: string) => Math.max(1, Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000))

/** Lượng dùng của mỗi lần ghi so với lần ghi trước đó, so sánh với ngày trước và bình quân 7 lần gần nhất. */
interface Stat { use: number; days: number; perDay: number; delta: number | null; diff: number | null; high: boolean; vsMonth?: string }
function stats(rows: Meter[], k: Key): Map<string, Stat> {
  const out = new Map<string, Stat>()
  const rates: number[] = []
  let prev: Meter | undefined
  for (const r of rows) {
    const v = r[k]
    if (v === null) continue
    if (prev) {
      const days = gap(prev.read_date, r.read_date)
      const use = v - (prev[k] as number)
      const perDay = use / days
      const last = rates[rates.length - 1]
      const recent = rates.slice(-7)
      const avg = recent.reduce((s, x) => s + x, 0) / (recent.length || 1)
      out.set(r.read_date, { use, days, perDay, delta: last === undefined ? null : perDay - last, diff: last && last > 0 ? (perDay - last) / last : null, high: recent.length >= 3 && avg > 0 && perDay > avg * 1.3 })
      rates.push(perDay)
    }
    prev = r
  }
  return out
}

interface Draft { date: string; e: string; w: string; reason: string }
const draftOf = (date: string, r?: Meter): Draft => ({ date, e: r?.electric == null ? '' : String(r.electric), w: r?.water == null ? '' : String(r.water), reason: '' })

/** Điện nước: thu ngân ghi chỉ số mỗi tối, mỗi ngày một dòng. Đã nhập thì phải bấm Sửa; ngày đã qua phải ghi lý do; có lịch sử sửa. */
export default function Utilities() {
  const { branches: all, branchId, can } = useAuth()
  const toast = useToast()
  const branches = all.filter(isStore)
  const br = pickBranch(branches, branchId)
  const [ym, setYmRaw] = useState(thisMonth())
  const [closing, setClosing] = useState(false)
  const [opening, setOpening] = useState(false)
  const [edit, setEdit] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const setYm = (x: string) => { setYmRaw(x); setEdit(null); setErr('') }
  useEffect(() => { setEdit(null); setErr('') }, [br])
  const m = monthRange(ym)
  const now = today()
  const openDate = addDays(m.from, -1) // số đầu kỳ = chỉ số ngày cuối tháng trước
  const canEdit = can('store.utility')
  const meters = useAsync(() => (br ? listMeters(br, addDays(m.from, -40), m.to) : Promise.resolve([] as Meter[])), [br, ym])
  const monthsQ = useAsync(() => (br ? listUtilityMonths(br) : Promise.resolve([])), [br, ym])
  const months = { ...monthsQ, data: monthsQ.data?.filter((x) => x.branch_id === br) }
  const rows = useMemo(() => (meters.data ?? []).filter((r) => r.branch_id === br).sort((a, b) => (a.read_date < b.read_date ? -1 : 1)), [meters.data, br])
  const byDate = useMemo(() => new Map(rows.map((r) => [r.read_date, r])), [rows])
  const inMonth = rows.filter((r) => r.read_date >= m.from && r.read_date <= m.to)
  const hist = useAsync(() => listMeterHistory(rows.filter((r) => r.read_date >= openDate && r.read_date <= m.to).map((r) => r.id)).catch(() => [] as MeterHistory[]), [meters.data])
  const st = useMemo(() => ({ electric: stats(rows, 'electric'), water: stats(rows, 'water') }), [rows])

  const before = (k: Key, date: string) => rows.filter((r) => r.read_date < date && r[k] !== null).slice(-1)[0]
  const after = (k: Key, date: string) => rows.find((r) => r.read_date > date && r[k] !== null)

  const calc = useMemo(() => {
    const one = (k: Key) => {
      const base = before(k, m.from)
      const last = inMonth.filter((r) => r[k] !== null).slice(-1)[0]
      const rs = [...(base ? [base] : []), ...inMonth].map((r) => ({ date: r.read_date, value: r[k] }))
      const du = dailyUse(rs).filter((x) => x.date >= m.from)
      const used = du.reduce((s, x) => s + x.use, 0)
      const dayCount = du.reduce((s, x) => s + x.days, 0)
      const perDay = dayCount ? used / dayCount : 0
      return { start: base ? (base[k] as number) : null, cur: last ? (last[k] as number) : null, used, perDay, proj: perDay * m.days }
    }
    const e = one('electric'); const w = one('water')
    // Đơn giá = tiền ÷ lượng của hóa đơn gần nhất trước tháng đang xem (đã gồm VAT)
    const bills = (months.data ?? []).filter((x) => x.month < ym).sort((a, b) => (a.month < b.month ? 1 : -1))
    const eb = bills.find((x) => (x.kwh ?? 0) > 0 && (x.electric_cost ?? 0) > 0)
    const wb = bills.find((x) => (x.m3 ?? 0) > 0 && (x.water_cost ?? 0) > 0)
    // Tháng đang xem đã chốt tiền thì dùng đơn giá của chính tháng đó
    const own = (months.data ?? []).find((x) => x.month === ym)
    const oe = own && (own.kwh ?? 0) > 0 && (own.electric_cost ?? 0) > 0
    const ow = own && (own.m3 ?? 0) > 0 && (own.water_cost ?? 0) > 0
    const ep = oe ? (own.electric_cost as number) / (own.kwh as number) : eb ? (eb.electric_cost as number) / (eb.kwh as number) : DEFAULT_KWH_PRICE
    const wp = ow ? (own.water_cost as number) / (own.m3 as number) : wb ? (wb.water_cost as number) / (wb.m3 as number) : null
    return {
      electric: { ...e, price: ep, priceFrom: oe ? ym : eb ? eb.month : null, est: e.proj * ep },
      water: { ...w, price: wp, priceFrom: ow ? ym : wb ? wb.month : null, est: wp === null ? null : w.proj * wp },
    }
  }, [rows, ym, months.data, br])
  const actual = (months.data ?? []).find((x) => x.month === ym)
  // Ngày ghi đầu tiên chưa có hôm trước để so: so với bình quân/ngày tháng trước (theo hóa đơn)
  const pm = shiftMonth(ym, -1)
  const pb = (months.data ?? []).find((x) => x.month === pm)
  const prevRate = { electric: pb?.kwh ? pb.kwh / monthRange(pm).days : null, water: pb?.m3 ? pb.m3 / monthRange(pm).days : null }
  const cmpOf = (k: Key, d: string): Stat | undefined => {
    const x = st[k].get(d)
    const r = prevRate[k]
    if (!x || x.delta !== null || !r) return x
    return { ...x, delta: x.perDay - r, diff: (x.perDay - r) / r, vsMonth: monthLabel(pm).replace('Tháng ', 'T').replace(/\/\d{4}$/, '') }
  }
  const openRow = byDate.get(openDate)

  // Mỗi ngày trong tháng dùng bao nhiêu (nhiều ngày gộp một lần ghi thì chia đều)
  const daily = useMemo(() => {
    const out = { electric: new Map<string, { v: number; merged: boolean }>(), water: new Map<string, { v: number; merged: boolean }>() }
    for (const { k } of KEYS) for (const [d, s] of st[k]) for (let i = 0; i < s.days; i++) out[k].set(addDays(d, -i), { v: s.perDay, merged: s.days > 1 })
    return out
  }, [st])

  async function save() {
    if (!edit) return
    const d = edit.date
    const cur = byDate.get(d)
    const v = { electric: parse(edit.e), water: parse(edit.w) }
    setErr('')
    for (const { k, label } of KEYS) {
      const x = v[k]
      if (x === null) continue
      if (!Number.isFinite(x) || x < 0) return setErr(`Chỉ số ${label.toLowerCase()} phải là số.`)
      const p = before(k, d); const n = after(k, d)
      if (p && x < (p[k] as number)) return setErr(`Chỉ số ${label.toLowerCase()} nhỏ hơn ngày ${vnDate(p.read_date)} (${f2(p[k] as number)}). Đồng hồ không chạy lùi, kiểm tra lại số.`)
      if (n && x > (n[k] as number)) return setErr(`Chỉ số ${label.toLowerCase()} lớn hơn ngày ${vnDate(n.read_date)} (${f2(n[k] as number)}).`)
    }
    if (v.electric === null && v.water === null) return setErr('Nhập ít nhất chỉ số điện hoặc nước.')
    if (cur && d < now && !edit.reason.trim()) return setErr('Ghi lý do sửa.')
    setBusy(true)
    try {
      const row: Omit<Meter, 'id'> = { branch_id: br, read_date: d, electric: v.electric, water: v.water, electric_photo: cur?.electric_photo ?? null, water_photo: cur?.water_photo ?? null, note: cur?.note ?? '' }
      if (cur) row.edit_reason = edit.reason.trim()
      await saveMeter(row)
      toast(cur ? 'Đã lưu chỉnh sửa' : 'Đã lưu chỉ số'); setEdit(null); meters.reload()
    } catch (e) { setErr(errText(e)) } finally { setBusy(false) }
  }

  const days: string[] = []
  for (let d = m.from; d <= m.to; d = addDays(d, 1)) days.push(d)
  const histRows = [...(hist.data ?? [])].reverse()

  return (
    <div className="stack">
      <div className="spread">
        <div className="row">
          <MonthNav value={ym} onChange={setYm} />
        </div>
        {can('store.check') && (
          <div className="row">
            <button className="mem-btn" onClick={() => setClosing(true)} disabled={!br}>Chốt tiền tháng</button>
          </div>
        )}
      </div>

      {meters.loading ? <Loading /> : meters.error ? <ErrorBox error={meters.error} retry={meters.reload} /> : (
        <>
          <div className="mem-grid-2">
            {KEYS.map(({ k, label, unit }) => {
              const c = calc[k]
              const cost = k === 'electric' ? actual?.electric_cost : actual?.water_cost
              const billQty = k === 'electric' ? actual?.kwh : actual?.m3
              // Chưa đủ chỉ số để tính lượng dùng nhưng đã chốt tiền: lấy theo số đã chốt
              const fromBill = c.used === 0 && cost != null && (billQty ?? 0) > 0
              const used = fromBill ? (billQty as number) : c.used
              return (
                <div key={k} className="mem-card">
                  <div className="spread"><b>{label}</b><span className="mem-caption">{unit}</span></div>
                  <div className="ut-sum">
                    <div><span>Đầu kỳ</span><b>{fv(c.start)}</b>{canEdit && <button className="link-btn" onClick={() => setOpening(true)}>Sửa</button>}</div>
                    <div><span>Hiện tại</span><b>{fv(c.cur)}</b></div>
                    <div><span>Đã dùng</span><b>{!fromBill && c.start === null && c.cur === null ? '—' : f2(used)}</b></div>
                    <div><span>Đơn giá</span><b>{c.price === null ? '—' : money(c.price)}</b></div>
                    <div className="ut-total"><span>Thành tiền</span><b>{fromBill ? money(cost as number) : c.price === null || (c.start === null && c.cur === null) ? '—' : money(c.used * c.price)}</b></div>
                  </div>
                  <div className="mem-caption ut-cost">
                    {cost != null ? <>Theo hóa đơn: <b>{money(cost)}</b></> : c.used > 0 ? (
                      <>Bình quân {f1(c.perDay)} {unit}/ngày{c.est !== null && <> · ước cả tháng ≈ <b>{money(c.est)}</b></>}
</>
                    ) : ' '}
                    <small className="ut-price">{c.price === null ? 'Chưa có tiền nước tháng trước để tính đơn giá' : c.priceFrom === ym ? 'Đơn giá chốt của tháng này, đã gồm VAT' : `Đơn giá ${c.priceFrom ? `theo ${monthLabel(c.priceFrom).toLowerCase()}` : 'tạm tính'}, đã gồm VAT`}</small>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="mem-grid-2">
            {KEYS.map(({ k, label, unit }) => <DailyChart key={k} title={`${label} dùng theo ngày`} unit={unit} days={days} data={daily[k]} />)}
          </div>

          <div className="mem-card">
            <div className="section-title">Chỉ số theo ngày</div>
            <div className="table-wrap ut-wrap"><table className="tbl keep ut-tbl">
              <thead>
                <tr><th rowSpan={2} className="ut-day-h">Ngày</th><th colSpan={3} className="ut-g">Điện (kWh)</th><th colSpan={3} className="ut-g">Nước (m³)</th><th rowSpan={2} /></tr>
                <tr>{KEYS.map(({ k }) => <Fragment key={k}><th className="ut-g">Chỉ số</th><th>Dùng</th><th>So hôm trước</th></Fragment>)}</tr>
              </thead>
              <tbody>
                {(openRow || calc.electric.start !== null || calc.water.start !== null) && (
                  <tr className="ut-open">
                    <td className="ut-day">{vnDate(openDate).slice(0, 5)}<small>Đầu kỳ</small></td>
                    {KEYS.map(({ k }) => {
                      const v = openRow?.[k] ?? calc[k].start
                      return <Fragment key={k}><td className="num ut-g">{v != null ? fk(k, v) : '—'}</td><td /><td /></Fragment>
                    })}
                    <td />
                  </tr>
                )}
                {days.map((d) => {
                const r = byDate.get(d)
                const editing = edit?.date === d
                const high = KEYS.some(({ k }) => st[k].get(d)?.high)
                return (
                  <Fragment key={d}>
                    <tr className={[high && !editing ? 'ut-high' : '', d > now ? 'ut-future' : ''].join(' ').trim() || undefined}>
                      <td className="ut-day">{vnDate(d).slice(0, 5)}{d === now && <small>Hôm nay</small>}</td>
                      {KEYS.map(({ k, label }) => {
                        const x = st[k].get(d)
                        return editing ? (
                          <Fragment key={k}>
                            <td className="num ut-g">
                              <input className="input ut-input" inputMode="decimal" aria-label={`Chỉ số ${label.toLowerCase()}`} value={k === 'electric' ? edit.e : edit.w}
                                onChange={(e) => setEdit({ ...edit, [k === 'electric' ? 'e' : 'w']: e.target.value })} />
                            </td>
                            <td className="num"><Live prev={before(k, d)} k={k} date={d} raw={k === 'electric' ? edit.e : edit.w} /></td>
                            <td />
                          </Fragment>
                        ) : (
                          <Fragment key={k}>
                            <td className="num ut-g">{r?.[k] != null ? fk(k, r[k] as number) : d > now ? '' : '—'}</td>
                            <td className="num">{x ? <>{fk(k, x.use)}{x.days > 1 && <small className="ut-sub">{x.days} ngày · {f1(x.perDay)}/ngày</small>}</> : ''}</td>
                            <td className="num"><Cmp s={cmpOf(k, d)} k={k} /></td>
                          </Fragment>
                        )
                      })}
                      <td className="ut-act">
                        {!editing && canEdit && d <= now && (
                          <button className="mem-btn mem-btn-sm" onClick={() => { setErr(''); setEdit(draftOf(d, r)) }}>{r ? 'Sửa' : 'Nhập'}</button>
                        )}
                      </td>
                    </tr>
                    {editing && (
                      <tr className="ut-edit"><td colSpan={8}>
                        <div className="row ut-edit-row">
                          {r && d < now && <input className="input" placeholder="Lý do sửa (bắt buộc)" aria-label="Lý do sửa" value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} />}
                          <span className="ut-grow" />
                          <button className="mem-btn mem-btn-sm" onClick={() => { setErr(''); setEdit(null) }}>Hủy</button>
                          <button className="mem-btn mem-btn-primary mem-btn-sm" disabled={busy} onClick={() => void save()}>{busy ? 'Đang lưu' : 'Lưu'}</button>
                        </div>
                        {err && <div className="alert bad" role="alert" style={{ marginTop: 8 }}>{err}</div>}
                      </td></tr>
                    )}
                  </Fragment>
                )
              })}</tbody>
            </table></div>
          </div>

          <div className="mem-card">
            <div className="section-title">Lịch sử sửa số liệu</div>
            {histRows.length === 0 ? <p className="mem-caption">Chưa có lần sửa nào.</p> : (
              <div className="table-wrap"><table className="tbl ut-hist">
                <thead><tr><th>Lúc sửa</th><th>Ngày số</th><th>Người sửa</th><th>Điện</th><th>Nước</th><th>Lý do</th></tr></thead>
                <tbody>{histRows.map((h) => {
                  const same = (hist.data ?? []).filter((x) => x.reading_id === h.reading_id)
                  const nx = same[same.indexOf(h) + 1]?.before ?? rows.find((r) => r.id === h.reading_id) ?? h.before
                  const cell = (k: Key) => (h.before[k] === nx[k] ? fv(nx[k]) : <>{fv(h.before[k])} → <b>{fv(nx[k])}</b></>)
                  return (
                    <tr key={h.id}>
                      <td>{new Date(h.changed_at).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}</td>
                      <td>{h.before.read_date === openDate ? 'Đầu kỳ' : vnDate(h.before.read_date).slice(0, 5)}</td>
                      <td>{h.changed_by_name || 'Không rõ'}</td>
                      <td className="num">{cell('electric')}</td>
                      <td className="num">{cell('water')}</td>
                      <td>{h.reason || '—'}</td>
                    </tr>
                  )
                })}</tbody>
              </table></div>
            )}
          </div>
        </>
      )}
      {opening && <OpeningForm branch={br} date={openDate} cur={byDate.get(openDate)} start={{ e: calc.electric.start, w: calc.water.start }} onClose={() => setOpening(false)} onSaved={meters.reload} />}
      {closing && <CloseMonthForm branch={br} ym={ym} cur={actual} prev={(months.data ?? []).filter((x) => x.month < ym).sort((a, b) => (a.month < b.month ? 1 : -1))[0]} estKwh={calc.electric.proj} estM3={calc.water.proj} onClose={() => setClosing(false)} onSaved={months.reload} />}
    </div>
  )
}

/** Cột dùng mỗi ngày, có đường bình quân. Chạm vào cột để xem số. */
function DailyChart({ title, unit, days, data }: { title: string; unit: string; days: string[]; data: Map<string, { v: number; merged: boolean }> }) {
  const [on, setOn] = useState<string | null>(null)
  const vals = days.map((d) => data.get(d)).filter((x): x is { v: number; merged: boolean } => !!x)
  const max = Math.max(0, ...vals.map((x) => x.v))
  const avg = vals.length ? vals.reduce((s, x) => s + x.v, 0) / vals.length : 0
  const top = days.reduce<string | null>((b, d) => ((data.get(d)?.v ?? -1) > (b ? data.get(b)?.v ?? -1 : -1) ? d : b), null)
  const sel = on ? data.get(on) : undefined
  const last = days[days.length - 1]
  const lastN = Number(last?.slice(8) ?? 0)
  return (
    <div className="mem-card">
      <div className="spread"><b>{title}</b><span className="mem-caption">{unit}/ngày</span></div>
      <div className="ut-readout">
        {on ? <>{vnDate(on).slice(0, 5)}: <b>{sel ? f1(sel.v) : '—'}</b> {sel && unit}{sel?.merged ? ' (chia đều nhiều ngày)' : ''}</>
          : vals.length ? <>Bình quân <b>{f1(avg)}</b> · cao nhất <b>{f2(max)}</b> ({top ? vnDate(top).slice(0, 5) : ''})</> : 'Chưa có số'}
      </div>
      <div className="ut-chart" onMouseLeave={() => setOn(null)}>
        {max > 0 && <div className="ut-avg" style={{ bottom: `${(avg / max) * 100}%` }} />}
        {days.map((d) => {
          const x = data.get(d)
          return (
            <button key={d} type="button" className={`ut-bar${x?.merged ? ' merged' : ''}${on === d ? ' on' : ''}`} aria-label={`${vnDate(d)}: ${x ? `${f2(x.v)} ${unit}` : 'chưa có'}`}
              onMouseEnter={() => setOn(d)} onFocus={() => setOn(d)} onClick={() => setOn(d)}>
              {x && max > 0 && <i style={{ height: `${Math.max(2, (x.v / max) * 100)}%` }} />}
            </button>
          )
        })}
      </div>
      <div className="ut-axis">{days.map((d) => { const n = Number(d.slice(8)); return <span key={d}>{d === last || ((n === 1 || n % 5 === 0) && n <= lastN - 2) ? n : ''}</span> })}</div>
    </div>
  )
}

/** So với ngày trước: chênh bao nhiêu và bao nhiêu % (theo lượng dùng bình quân mỗi ngày). */
function Cmp({ s, k }: { s?: Stat; k: Key }) {
  if (!s || s.delta === null || s.diff === null) return null
  const up = s.delta > 0
  const flat = Math.abs(s.diff) < 0.005
  return (
    <span className={`ut-cmp${flat ? '' : up ? ' up' : ' dn'}${s.high ? ' hi' : ''}`}>
      {flat ? '=' : up ? '▲' : '▼'} {s.delta > 0 ? '+' : ''}{fk(k, s.delta)}<small>{flat ? '0%' : `${up ? '+' : ''}${Math.round(s.diff * 100)}%`}{s.vsMonth && ` so TB ${s.vsMonth}`}</small>
    </span>
  )
}

/** Đang gõ: tính luôn dùng thêm bao nhiêu so với lần ghi trước. */
function Live({ prev, k, date, raw }: { prev?: Meter; k: Key; date: string; raw: string }) {
  const v = parse(raw)
  if (v === null || !Number.isFinite(v) || !prev) return prev ? <div className="ut-use">Trước: {f2(prev[k] as number)}</div> : null
  const use = v - (prev[k] as number)
  if (use < 0) return <div className="ut-use hi">Nhỏ hơn {f2(prev[k] as number)}</div>
  const days = gap(prev.read_date, date)
  return <div className="ut-use">{f2(use)}{days > 1 ? ` · ${days} ngày` : ''}</div>
}

/** Số đầu kỳ tự lấy từ chỉ số ngày cuối tháng trước; nút Sửa để chỉnh khi cần (có lý do nếu đã có số). */
function OpeningForm({ branch, date, cur, start, onClose, onSaved }: { branch: string; date: string; cur?: Meter; start: { e: number | null; w: number | null }; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [e, setE] = useState(String(cur?.electric ?? start.e ?? ''))
  const [w, setW] = useState(String(cur?.water ?? start.w ?? ''))
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  async function go() {
    const en = parse(e); const wn = parse(w)
    if ((en !== null && !Number.isFinite(en)) || (wn !== null && !Number.isFinite(wn))) return setErr('Chỉ số phải là số.')
    if (en === null && wn === null) return setErr('Nhập ít nhất một chỉ số.')
    if (cur && !reason.trim()) return setErr('Ghi lý do sửa.')
    try {
      const row: Omit<Meter, 'id'> = { branch_id: branch, read_date: date, electric: en, water: wn, electric_photo: cur?.electric_photo ?? null, water_photo: cur?.water_photo ?? null, note: cur?.note ?? '' }
      if (cur) row.edit_reason = reason.trim()
      await saveMeter(row); toast('Đã lưu số đầu kỳ'); onSaved(); onClose()
    } catch (x) { setErr(errText(x)) }
  }
  return (
    <Modal title="Sửa số đầu kỳ" onClose={onClose}>
      <div className="stack">
        <div className="mem-caption">Là chỉ số ngày {vnDate(date)} (cuối kỳ trước).</div>
        <div className="form-grid">
          <div className="field"><label htmlFor="op-e">Chỉ số điện (kWh)</label><input id="op-e" className="input ut-input" inputMode="decimal" value={e} onChange={(x) => setE(x.target.value)} /></div>
          <div className="field"><label htmlFor="op-w">Chỉ số nước (m³)</label><input id="op-w" className="input ut-input" inputMode="decimal" value={w} onChange={(x) => setW(x.target.value)} /></div>
        </div>
        {cur && <div className="field"><label htmlFor="op-r">Lý do sửa</label><input id="op-r" className="input" value={reason} onChange={(x) => setReason(x.target.value)} /></div>}
        {err && <div className="alert bad" role="alert">{err}</div>}
        <div className="row" style={{ justifyContent: 'flex-end' }}><button className="mem-btn" onClick={onClose}>Hủy</button><button className="mem-btn mem-btn-primary" onClick={() => void go()}>Lưu</button></div>
      </div>
    </Modal>
  )
}

/** Tiền theo đơn giá: lượng × đơn giá chưa VAT × (1 + VAT%) + phí (đã gồm VAT), làm tròn đồng. */
const byPrice = (qty: number, price: number, vat: number, fee = 0) => Math.round(qty * price * (1 + vat / 100)) + fee

/**
 * Chốt tiền điện nước một tháng. Hai cách: theo hóa đơn (ghi tổng tiền trên hóa đơn) hoặc theo đơn giá
 * (chi nhánh thuê lại, chủ nhà tính theo đơn giá: chưa VAT, % VAT, phí thoát nước). Đơn giá mặc định lấy tháng trước.
 */
function CloseMonthForm({ branch, ym, cur, prev, estKwh, estM3, onClose, onSaved }: { branch: string; ym: string; cur?: UtilityMonth; prev?: UtilityMonth; estKwh: number; estM3: number; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const src = cur?.electric_price != null || cur?.water_price != null ? cur : cur ? undefined : prev?.electric_price != null || prev?.water_price != null ? prev : undefined
  const [mode, setMode] = useState<'bill' | 'price'>(src ? 'price' : 'bill')
  const [kwh, setKwh] = useState(cur?.kwh ?? Math.round(estKwh)); const [m3, setM3] = useState(cur?.m3 ?? Math.round(estM3))
  const [ec, setEc] = useState(cur?.electric_cost ?? 0); const [wc, setWc] = useState(cur?.water_cost ?? 0)
  const [ep, setEp] = useState(src?.electric_price ?? 0); const [ev, setEv] = useState(src?.electric_vat ?? 10)
  const [wp, setWp] = useState(src?.water_price ?? 0); const [wv, setWv] = useState(src?.water_vat ?? 5)
  const [wf, setWf] = useState(cur?.water_fee ?? 0)
  const [note, setNote] = useState(cur?.note ?? '')
  const eTotal = mode === 'price' ? byPrice(kwh, ep, ev) : ec
  const wTotal = mode === 'price' ? byPrice(m3, wp, wv, wf) : wc
  const pct = (v: string) => { const n = Number(v.replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : 0 }
  async function go() {
    const priced = mode === 'price'
    try {
      await saveUtilityMonth({
        branch_id: branch, month: ym, kwh, m3, electric_cost: eTotal, water_cost: wTotal, note: note.trim(),
        electric_price: priced ? ep : null, electric_vat: priced ? ev : null, water_price: priced ? wp : null, water_vat: priced ? wv : null, water_fee: priced ? wf : null,
      })
      toast('Đã chốt tiền điện nước'); onSaved(); onClose()
    } catch (e) { toast(errText(e), true) }
  }
  return (
    <Modal title={`Chốt tiền điện nước ${monthLabel(ym).toLowerCase()}`} onClose={onClose}>
      <div className="stack">
        <div className="seg" role="tablist" aria-label="Cách nhập">
          <button role="tab" aria-selected={mode === 'bill'} className={mode === 'bill' ? 'on' : ''} onClick={() => setMode('bill')}>Theo hóa đơn</button>
          <button role="tab" aria-selected={mode === 'price'} className={mode === 'price' ? 'on' : ''} onClick={() => setMode('price')}>Theo đơn giá</button>
        </div>
        <div className="form-grid">
          <div className="field"><label htmlFor="cm-k">Điện tiêu thụ (kWh)</label><input id="cm-k" className="input" type="number" value={kwh} onChange={(e) => setKwh(Number(e.target.value))} /></div>
          <div className="field"><label htmlFor="cm-m">Nước tiêu thụ (m³)</label><input id="cm-m" className="input" type="number" value={m3} onChange={(e) => setM3(Number(e.target.value))} /></div>
          {mode === 'bill' ? (
            <>
              <div className="field"><label htmlFor="cm-ec">Tiền điện trên hóa đơn</label><MoneyInput id="cm-ec" value={ec} onChange={setEc} /></div>
              <div className="field"><label htmlFor="cm-wc">Tiền nước trên hóa đơn</label><MoneyInput id="cm-wc" value={wc} onChange={setWc} /></div>
            </>
          ) : (
            <>
              <div className="field"><label htmlFor="cm-ep">Đơn giá điện chưa VAT (đ/kWh)</label><MoneyInput id="cm-ep" value={ep} onChange={setEp} /></div>
              <div className="field"><label htmlFor="cm-wp">Đơn giá nước chưa VAT (đ/m³)</label><MoneyInput id="cm-wp" value={wp} onChange={setWp} /></div>
              <div className="field"><label htmlFor="cm-ev">VAT điện (%)</label><input id="cm-ev" className="input" inputMode="decimal" value={ev} onChange={(e) => setEv(pct(e.target.value))} /></div>
              <div className="field"><label htmlFor="cm-wv">VAT nước (%)</label><input id="cm-wv" className="input" inputMode="decimal" value={wv} onChange={(e) => setWv(pct(e.target.value))} /></div>
              <div className="ut-spacer" />
              <div className="field"><label htmlFor="cm-wf">Phí thoát nước &amp; XLNT (gồm VAT)</label><MoneyInput id="cm-wf" value={wf} onChange={setWf} /></div>
            </>
          )}
        </div>
        <div className="ut-sum ut-close">
          <div><span>Tiền điện</span><b>{money(eTotal)}</b><small>{kwh > 0 && eTotal > 0 ? `${money(eTotal / kwh)}/kWh gồm VAT` : '—'}</small></div>
          <div><span>Tiền nước</span><b>{money(wTotal)}</b><small>{m3 > 0 && wTotal > 0 ? `${money(wTotal / m3)}/m³ gồm VAT${mode === 'price' && wf ? ' và phí' : ''}` : '—'}</small></div>
          <div className="ut-total"><span>Cộng</span><b>{money(eTotal + wTotal)}</b></div>
        </div>
        <div className="mem-caption">Tháng sau ước tính tiền theo đơn giá gồm VAT ở trên.</div>
        <div className="field"><label htmlFor="cm-n">Ghi chú</label><input id="cm-n" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <div className="row" style={{ justifyContent: 'flex-end' }}><button className="mem-btn" onClick={onClose}>Hủy</button><button className="mem-btn mem-btn-primary" onClick={() => void go()}>Lưu</button></div>
      </div>
    </Modal>
  )
}
