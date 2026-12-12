import { Fragment, useMemo, useState } from 'react'
import { useAuth } from '../../core/auth'
import { addDays, monthLabel, monthRange, money, shiftMonth, thisMonth, today, vnDate } from '../../core/format'
import { isDemo, sb } from '../../core/supabase'
import { ErrorBox, Loading, Modal, MoneyInput, errText, useAsync, useToast } from '../../core/ui'
import { isStore } from './PhotoBits'
import { listMeterHistory, listMeters, listUtilityMonths, saveMeter, saveUtilityMonth, type Meter, type MeterHistory } from './api'
import { DEFAULT_ELECTRIC_TIERS, DEFAULT_WATER_TIERS, VAT_UTILITY, dailyUse, tierCost, type Tier } from './utility'

interface Tariff { electric: Tier[]; water: Tier[]; vat: number }
const DEFAULT_TARIFF: Tariff = { electric: DEFAULT_ELECTRIC_TIERS, water: DEFAULT_WATER_TIERS, vat: VAT_UTILITY }
const LS = 'qltc-utility-tariff'

async function loadTariff(): Promise<Tariff> {
  try {
    if (!isDemo) {
      const { data } = await sb().from('app_settings').select('value').eq('key', 'utility_tariff').maybeSingle()
      if (data?.value) return data.value as Tariff
    } else {
      const s = localStorage.getItem(LS)
      if (s) return JSON.parse(s) as Tariff
    }
  } catch { /* dùng mặc định */ }
  return DEFAULT_TARIFF
}
async function saveTariff(t: Tariff): Promise<void> {
  if (isDemo) return localStorage.setItem(LS, JSON.stringify(t))
  const { error } = await sb().from('app_settings').upsert({ key: 'utility_tariff', value: t, updated_at: new Date().toISOString() })
  if (error) throw error
}

type Key = 'electric' | 'water'
const KEYS: { k: Key; label: string; unit: string }[] = [{ k: 'electric', label: 'Điện', unit: 'kWh' }, { k: 'water', label: 'Nước', unit: 'm³' }]
const nf = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })
const f2 = (n: number) => nf.format(n)
const nf1 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 })
const f1 = (n: number) => nf1.format(n)
const fv = (n: number | null | undefined) => (n == null ? '—' : f2(n))
const parse = (s: string): number | null => (s.trim() === '' ? null : Number(s.replace(/\s/g, '').replace(',', '.')))
const gap = (a: string, b: string) => Math.max(1, Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000))

/** Lượng dùng của mỗi lần ghi so với lần ghi trước đó, so sánh với ngày trước và bình quân 7 lần gần nhất. */
interface Stat { use: number; days: number; perDay: number; delta: number | null; diff: number | null; high: boolean }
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
  const [brPick, setBr] = useState('')
  const br = brPick || branches.find((b) => b.id === branchId)?.id || branches[0]?.id || ''
  const [ym, setYmRaw] = useState(thisMonth())
  const [closing, setClosing] = useState(false)
  const [opening, setOpening] = useState(false)
  const [tariffOpen, setTariffOpen] = useState(false)
  const [edit, setEdit] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const setYm = (x: string) => { setYmRaw(x); setEdit(null); setErr('') }
  const m = monthRange(ym)
  const now = today()
  const openDate = addDays(m.from, -1) // số đầu kỳ = chỉ số ngày cuối tháng trước
  const canEdit = can('store.utility')
  const meters = useAsync(() => (br ? listMeters(br, addDays(m.from, -40), m.to) : Promise.resolve([] as Meter[])), [br, ym])
  const months = useAsync(() => (br ? listUtilityMonths(br) : Promise.resolve([])), [br, ym])
  const tariff = useAsync(loadTariff, [])
  const t = tariff.data ?? DEFAULT_TARIFF
  const rows = useMemo(() => [...(meters.data ?? [])].sort((a, b) => (a.read_date < b.read_date ? -1 : 1)), [meters.data])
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
    return { electric: { ...e, est: tierCost(e.proj, t.electric) * (1 + t.vat) }, water: { ...w, est: tierCost(w.proj, t.water) * (1 + t.vat) } }
  }, [rows, ym, t])
  const actual = (months.data ?? []).find((x) => x.month === ym)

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
          {branches.length > 1 && <select className="input" aria-label="Cửa hàng" value={br} onChange={(e) => { setBr(e.target.value); setEdit(null); setErr('') }}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
          <button className="mem-btn mem-btn-sm" onClick={() => setYm(shiftMonth(ym, -1))} aria-label="Tháng trước">‹</button>
          <b>{monthLabel(ym)}</b>
          <button className="mem-btn mem-btn-sm" onClick={() => setYm(shiftMonth(ym, 1))} aria-label="Tháng sau">›</button>
        </div>
        {can('store.check') && (
          <div className="row">
            {can('admin.users') && <button className="mem-btn" onClick={() => setTariffOpen(true)}>Biểu giá</button>}
            <button className="mem-btn" onClick={() => setClosing(true)} disabled={!br}>Nhập hóa đơn tháng</button>
          </div>
        )}
      </div>

      {meters.loading ? <Loading /> : meters.error ? <ErrorBox error={meters.error} retry={meters.reload} /> : (
        <>
          <div className="mem-grid-2">
            {KEYS.map(({ k, label, unit }) => {
              const c = calc[k]
              const cost = k === 'electric' ? actual?.electric_cost : actual?.water_cost
              return (
                <div key={k} className="mem-card">
                  <div className="spread"><b>{label}</b><span className="mem-caption">{unit}</span></div>
                  <div className="ut-sum">
                    <div><span>Đầu kỳ</span><b>{fv(c.start)}</b>{canEdit && <button className="link-btn" onClick={() => setOpening(true)}>Sửa</button>}</div>
                    <div><span>Hiện tại</span><b>{fv(c.cur)}</b></div>
                    <div><span>Đã dùng</span><b>{c.start === null && c.cur === null ? '—' : f2(c.used)}</b></div>
                  </div>
                  <div className="mem-caption ut-cost">
                    {cost != null ? <>Theo hóa đơn: <b>{money(cost)}</b></> : c.used > 0 ? <>Bình quân {f1(c.perDay)} {unit}/ngày · ước cả tháng ≈ {money(c.est)}</> : ' '}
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
              <tbody>{days.map((d) => {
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
                            <td className="num ut-g">{r?.[k] != null ? f2(r[k] as number) : d > now ? '' : '—'}</td>
                            <td className="num">{x ? <>{f2(x.use)}{x.days > 1 && <small className="ut-sub">{x.days} ngày · {f1(x.perDay)}/ngày</small>}</> : ''}</td>
                            <td className="num"><Cmp s={x} /></td>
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
      {closing && <CloseMonthForm branch={br} ym={ym} cur={actual} estKwh={calc.electric.proj} estM3={calc.water.proj} onClose={() => setClosing(false)} onSaved={months.reload} />}
      {tariffOpen && <TariffForm tariff={t} onClose={() => setTariffOpen(false)} onSaved={tariff.reload} />}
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
function Cmp({ s }: { s?: Stat }) {
  if (!s || s.delta === null || s.diff === null) return null
  const up = s.delta > 0
  const flat = Math.abs(s.diff) < 0.005
  return (
    <span className={`ut-cmp${flat ? '' : up ? ' up' : ' dn'}${s.high ? ' hi' : ''}`}>
      {flat ? '=' : up ? '▲' : '▼'} {s.delta > 0 ? '+' : ''}{f1(s.delta)}<small>{flat ? '0%' : `${up ? '+' : ''}${Math.round(s.diff * 100)}%`}</small>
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

function CloseMonthForm({ branch, ym, cur, estKwh, estM3, onClose, onSaved }: { branch: string; ym: string; cur?: { kwh: number | null; m3: number | null; electric_cost: number | null; water_cost: number | null; note: string }; estKwh: number; estM3: number; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [kwh, setKwh] = useState(cur?.kwh ?? Math.round(estKwh)); const [m3, setM3] = useState(cur?.m3 ?? Math.round(estM3))
  const [ec, setEc] = useState(cur?.electric_cost ?? 0); const [wc, setWc] = useState(cur?.water_cost ?? 0)
  const [note, setNote] = useState(cur?.note ?? '')
  async function go() {
    try { await saveUtilityMonth({ branch_id: branch, month: ym, kwh, m3, electric_cost: ec, water_cost: wc, note: note.trim() }); toast('Đã chốt số thật'); onSaved(); onClose() } catch (e) { toast(errText(e), true) }
  }
  return (
    <Modal title={`Chốt số thật ${monthLabel(ym)}`} onClose={onClose}>
      <div className="stack">
        <div className="form-grid">
          <div className="field"><label htmlFor="cm-k">Điện tiêu thụ (kWh)</label><input id="cm-k" className="input" type="number" value={kwh} onChange={(e) => setKwh(Number(e.target.value))} /></div>
          <div className="field"><label htmlFor="cm-m">Nước tiêu thụ (m³)</label><input id="cm-m" className="input" type="number" value={m3} onChange={(e) => setM3(Number(e.target.value))} /></div>
          <div className="field"><label htmlFor="cm-ec">Tiền điện trên hóa đơn</label><MoneyInput id="cm-ec" value={ec} onChange={setEc} /></div>
          <div className="field"><label htmlFor="cm-wc">Tiền nước trên hóa đơn</label><MoneyInput id="cm-wc" value={wc} onChange={setWc} /></div>
        </div>
        <div className="field"><label htmlFor="cm-n">Ghi chú</label><input id="cm-n" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <div className="row" style={{ justifyContent: 'flex-end' }}><button className="mem-btn" onClick={onClose}>Hủy</button><button className="mem-btn mem-btn-primary" onClick={() => void go()}>Lưu</button></div>
      </div>
    </Modal>
  )
}

function TariffForm({ tariff, onClose, onSaved }: { tariff: Tariff; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [t, setT] = useState<Tariff>(JSON.parse(JSON.stringify(tariff)))
  const edit = (k: 'electric' | 'water', i: number, p: Partial<Tier>) => setT({ ...t, [k]: t[k].map((x, j) => (j === i ? { ...x, ...p } : x)) })
  async function go() { try { await saveTariff(t); toast('Đã lưu biểu giá'); onSaved(); onClose() } catch (e) { toast(errText(e), true) } }
  const block = (k: 'electric' | 'water', title: string, unit: string) => (
    <div className="stack"><div className="section-title">{title}</div>
      {t[k].map((x, i) => (
        <div key={i} className="row">
          <span style={{ width: 120 }}>{x.upTo === null ? 'Bậc cuối' : <>đến <input className="input" style={{ width: 70 }} type="number" aria-label="Đến mức" value={x.upTo} onChange={(e) => edit(k, i, { upTo: Number(e.target.value) })} /> {unit}</>}</span>
          <input className="input" style={{ width: 110 }} type="number" aria-label="Đơn giá" value={x.price} onChange={(e) => edit(k, i, { price: Number(e.target.value) })} /> đ/{unit}
        </div>
      ))}</div>
  )
  return (
    <Modal title="Biểu giá điện nước" onClose={onClose}>
      <div className="stack">
        {block('electric', 'Điện (bậc thang)', 'kWh')}{block('water', 'Nước (bậc thang)', 'm³')}
        <div className="field"><label htmlFor="tf-v">VAT (%)</label><input id="tf-v" className="input" type="number" value={Math.round(t.vat * 100)} onChange={(e) => setT({ ...t, vat: Number(e.target.value) / 100 })} /></div>
        <div className="mem-caption">Đơn giá mẫu, bạn sửa lại theo hóa đơn thật. Biểu giá dùng chung cho mọi cửa hàng.</div>
        <div className="row" style={{ justifyContent: 'flex-end' }}><button className="mem-btn" onClick={onClose}>Hủy</button><button className="mem-btn mem-btn-primary" onClick={() => void go()}>Lưu</button></div>
      </div>
    </Modal>
  )
}
