import { Fragment, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../core/auth'
import { addDays, monthLabel, monthRange, money, shiftMonth, thisMonth, today, vnDate } from '../../core/format'
import { compressImage } from '../../core/image'
import { isDemo, sb } from '../../core/supabase'
import { ErrorBox, Loading, Modal, MoneyInput, errText, useAsync, useToast } from '../../core/ui'
import { PhotoLinks, isStore } from './PhotoBits'
import { listMeterHistory, listMeters, listUtilityMonths, saveMeter, saveUtilityMonth, uploadPhoto, type Meter, type MeterHistory } from './api'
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
const parse = (s: string): number | null => (s.trim() === '' ? null : Number(s.replace(/\s/g, '').replace(',', '.')))
const gap = (a: string, b: string) => Math.max(1, Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000))

/** Lượng dùng của mỗi lần ghi so với lần ghi trước đó, so sánh với ngày trước và bình quân 7 lần gần nhất. */
interface Stat { use: number; days: number; perDay: number; diff: number | null; high: boolean }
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
      out.set(r.read_date, { use, days, perDay, diff: last && last > 0 ? (perDay - last) / last : null, high: recent.length >= 3 && avg > 0 && perDay > avg * 1.3 })
      rates.push(perDay)
    }
    prev = r
  }
  return out
}

interface Draft { date: string; e: string; w: string; reason: string; ef: File | null; wf: File | null }
const blank = (date: string, r?: Meter): Draft => ({ date, e: r?.electric == null ? '' : String(r.electric), w: r?.water == null ? '' : String(r.water), reason: '', ef: null, wf: null })

/** Điện nước: thu ngân ghi chỉ số mỗi tối, mỗi ngày một dòng. Ngày đã qua muốn sửa phải ghi lý do, có lịch sử sửa. */
export default function Utilities() {
  const { branches: all, branchId, can } = useAuth()
  const toast = useToast()
  const branches = all.filter(isStore)
  const [br, setBr] = useState(branches.find((b) => b.id === branchId)?.id || branches[0]?.id || '')
  useEffect(() => { if (!br && branches[0]) setBr(branches[0].id) }, [br, branches])
  const [ym, setYm] = useState(thisMonth())
  const [closing, setClosing] = useState(false)
  const [opening, setOpening] = useState(false)
  const [tariffOpen, setTariffOpen] = useState(false)
  const [edit, setEdit] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const m = monthRange(ym)
  const now = today()
  const canEdit = can('store.utility')
  const meters = useAsync(() => (br ? listMeters(br, addDays(m.from, -40), m.to) : Promise.resolve([] as Meter[])), [br, ym])
  const months = useAsync(() => (br ? listUtilityMonths(br) : Promise.resolve([])), [br, ym])
  const tariff = useAsync(loadTariff, [])
  const t = tariff.data ?? DEFAULT_TARIFF
  const rows = useMemo(() => [...(meters.data ?? [])].sort((a, b) => (a.read_date < b.read_date ? -1 : 1)), [meters.data])
  const byDate = useMemo(() => new Map(rows.map((r) => [r.read_date, r])), [rows])
  const inMonth = rows.filter((r) => r.read_date >= m.from && r.read_date <= m.to)
  const hist = useAsync(() => listMeterHistory(inMonth.map((r) => r.id)).catch(() => [] as MeterHistory[]), [meters.data])
  const st = useMemo(() => ({ electric: stats(rows, 'electric'), water: stats(rows, 'water') }), [rows])

  const before = (k: Key, date: string) => rows.filter((r) => r.read_date < date && r[k] !== null).slice(-1)[0]
  const after = (k: Key, date: string) => rows.find((r) => r.read_date > date && r[k] !== null)

  // Ô nhập của hôm nay luôn mở sẵn nếu hôm nay chưa ghi
  useEffect(() => {
    if (!edit && canEdit && meters.data && now >= m.from && now <= m.to && !byDate.has(now)) setEdit(blank(now))
  }, [edit, canEdit, meters.data, byDate, ym])
  useEffect(() => { setEdit(null); setErr('') }, [br, ym])

  const calc = useMemo(() => {
    const one = (k: Key) => {
      const base = before(k, m.from)
      const last = inMonth.filter((r) => r[k] !== null).slice(-1)[0]
      const rs = [...(base ? [base] : []), ...inMonth].map((r) => ({ date: r.read_date, value: r[k] }))
      const du = dailyUse(rs).filter((x) => x.date >= m.from)
      const used = du.reduce((s, x) => s + x.use, 0)
      const dayCount = du.reduce((s, x) => s + x.days, 0)
      const perDay = dayCount ? used / dayCount : 0
      return { start: base ? (base[k] as number) : null, cur: last ? (last[k] as number) : null, used, proj: perDay * m.days }
    }
    const e = one('electric'); const w = one('water')
    return { electric: { ...e, est: tierCost(e.proj, t.electric) * (1 + t.vat) }, water: { ...w, est: tierCost(w.proj, t.water) * (1 + t.vat) } }
  }, [rows, ym, t])
  const actual = (months.data ?? []).find((x) => x.month === ym)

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
    if (d === m.to && v.electric !== null && !edit.ef && !cur?.electric_photo) return setErr('Ngày cuối tháng cần chụp đồng hồ điện.')
    if (d === m.to && v.water !== null && !edit.wf && !cur?.water_photo) return setErr('Ngày cuối tháng cần chụp đồng hồ nước.')
    setBusy(true)
    try {
      const ep = edit.ef ? await uploadPhoto(br, await compressImage(edit.ef)) : null
      const wp = edit.wf ? await uploadPhoto(br, await compressImage(edit.wf)) : null
      const row: Omit<Meter, 'id'> = { branch_id: br, read_date: d, electric: v.electric, water: v.water, electric_photo: ep || cur?.electric_photo || null, water_photo: wp || cur?.water_photo || null, note: cur?.note ?? '' }
      if (cur) row.edit_reason = edit.reason.trim()
      await saveMeter(row)
      toast(cur ? 'Đã lưu chỉnh sửa' : 'Đã lưu chỉ số'); setEdit(null); meters.reload()
    } catch (e) { setErr(errText(e)) } finally { setBusy(false) }
  }

  const days: string[] = []
  for (let d = now < m.to ? now : m.to; d >= m.from; d = addDays(d, -1)) days.push(d)

  return (
    <div className="stack">
      <div className="spread">
        <div className="row">
          {branches.length > 1 && <select className="input" aria-label="Cửa hàng" value={br} onChange={(e) => setBr(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}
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
                    <div><span>Đầu kỳ</span><b>{c.start === null ? '—' : f2(c.start)}</b></div>
                    <div><span>Hiện tại</span><b>{c.cur === null ? '—' : f2(c.cur)}</b></div>
                    <div><span>Đã dùng</span><b>{c.start === null && c.cur === null ? '—' : f2(c.used)}</b></div>
                  </div>
                  <div className="mem-caption ut-cost">
                    {cost != null ? <>Theo hóa đơn: <b>{money(cost)}</b></> : c.used > 0 ? <>Ước cả tháng ≈ {money(c.est)}</> : c.start === null ? (canEdit ? <button className="link-btn" onClick={() => setOpening(true)}>Nhập số đầu kỳ</button> : 'Chưa có số đầu kỳ') : ' '}
                  </div>
                </div>
              )
            })}
          </div>

          <div className="mem-card">
            <div className="section-title">Chỉ số theo ngày</div>
            {days.length === 0 ? <p className="mem-caption">Tháng này chưa tới.</p> : (
              <div className="table-wrap"><table className="tbl keep ut-tbl">
                <thead><tr><th>Ngày</th><th>Điện (kWh)</th><th>Nước (m³)</th><th /></tr></thead>
                <tbody>{days.map((d) => {
                  const r = byDate.get(d)
                  const editing = edit?.date === d
                  const h = r ? (hist.data ?? []).filter((x) => x.reading_id === r.id) : []
                  const high = KEYS.some(({ k }) => st[k].get(d)?.high)
                  return (
                    <Fragment key={d}>
                      <tr className={high && !editing ? 'ut-high' : undefined}>
                        <td className="ut-day">{vnDate(d).slice(0, 5)}{d === now && <small>Hôm nay</small>}{d === m.to && <small>Chốt kỳ</small>}</td>
                        {KEYS.map(({ k }) => (
                          <td key={k} className="num">
                            {editing ? (
                              <>
                                <input className="input ut-input" inputMode="decimal" aria-label={`Chỉ số ${k === 'electric' ? 'điện' : 'nước'}`} value={k === 'electric' ? edit.e : edit.w}
                                  onChange={(e) => setEdit({ ...edit, [k === 'electric' ? 'e' : 'w']: e.target.value })} />
                                <Live prev={before(k, d)} k={k} date={d} raw={k === 'electric' ? edit.e : edit.w} />
                              </>
                            ) : r?.[k] != null ? (
                              <><div>{f2(r[k] as number)}</div><Use s={st[k].get(d)} /></>
                            ) : '—'}
                          </td>
                        ))}
                        <td className="ut-act">
                          {!editing && canEdit && <button className="mem-btn mem-btn-sm" onClick={() => { setErr(''); setEdit(blank(d, r)) }}>{r ? 'Sửa' : 'Ghi bù'}</button>}
                        </td>
                      </tr>
                      {editing && (
                        <tr className="ut-edit"><td colSpan={4}>
                          <div className="row ut-edit-row">
                            {r && d < now && <input className="input" placeholder="Lý do sửa (bắt buộc)" value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} />}
                            <PhotoPick label="Ảnh điện" file={edit.ef} onChange={(f) => setEdit({ ...edit, ef: f })} />
                            <PhotoPick label="Ảnh nước" file={edit.wf} onChange={(f) => setEdit({ ...edit, wf: f })} />
                            <span className="ut-grow" />
                            {(r || d !== now) && <button className="mem-btn mem-btn-sm" onClick={() => { setErr(''); setEdit(null) }}>Hủy</button>}
                            <button className="mem-btn mem-btn-primary mem-btn-sm" disabled={busy} onClick={() => void save()}>{busy ? 'Đang lưu' : 'Lưu'}</button>
                          </div>
                        </td></tr>
                      )}
                      {editing && err && <tr className="ut-edit"><td colSpan={4}><div className="alert bad" role="alert">{err}</div></td></tr>}
                      {!editing && r && (h.length > 0 || r.electric_photo || r.water_photo) && (
                        <tr className="ut-edit"><td colSpan={4}>
                          <div className="row ut-edit-row">
                            {h.length > 0 && <MeterHistoryView now={r} rows={h} />}
                            <span className="ut-grow" />
                            <PhotoLinks paths={[r.electric_photo ?? '', r.water_photo ?? ''].filter(Boolean)} />
                          </div>
                        </td></tr>
                      )}
                    </Fragment>
                  )
                })}</tbody>
              </table></div>
            )}
          </div>
        </>
      )}
      {opening && <OpeningForm branch={br} date={addDays(m.from, -1)} cur={byDate.get(addDays(m.from, -1))} onClose={() => setOpening(false)} onSaved={meters.reload} />}
      {closing && <CloseMonthForm branch={br} ym={ym} cur={actual} estKwh={calc.electric.proj} estM3={calc.water.proj} onClose={() => setClosing(false)} onSaved={months.reload} />}
      {tariffOpen && <TariffForm tariff={t} onClose={() => setTariffOpen(false)} onSaved={tariff.reload} />}
    </div>
  )
}

/** Dòng nhỏ dưới chỉ số: dùng bao nhiêu, tăng giảm so với ngày trước. */
function Use({ s }: { s?: Stat }) {
  if (!s) return null
  const pct = s.diff === null ? '' : ` ${s.diff >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(s.diff * 100))}%`
  return <div className={`ut-use${s.high ? ' hi' : s.diff !== null && s.diff < 0 ? ' dn' : ''}`}>+{f2(s.use)}{s.days > 1 ? ` · ${s.days} ngày` : pct}</div>
}

/** Đang gõ: tính luôn dùng thêm bao nhiêu so với lần ghi trước. */
function Live({ prev, k, date, raw }: { prev?: Meter; k: Key; date: string; raw: string }) {
  const v = parse(raw)
  if (v === null || !Number.isFinite(v) || !prev) return prev ? <div className="ut-use">Trước: {f2(prev[k] as number)}</div> : null
  const use = v - (prev[k] as number)
  if (use < 0) return <div className="ut-use hi">Nhỏ hơn {f2(prev[k] as number)}</div>
  const days = gap(prev.read_date, date)
  return <div className="ut-use">+{f2(use)}{days > 1 ? ` · ${days} ngày` : ''}</div>
}

function PhotoPick({ label, file, onChange }: { label: string; file: File | null; onChange: (f: File | null) => void }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!file) return setUrl('')
    const u = URL.createObjectURL(file); setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  if (file) return <span className="ut-thumb"><img src={url} alt={label} /><button type="button" aria-label={`Bỏ ${label.toLowerCase()}`} onClick={() => onChange(null)}>×</button></span>
  return (
    <label className="mem-btn mem-btn-sm ut-photo">📷 {label}
      <input type="file" accept="image/*" hidden onChange={(e) => onChange(e.target.files?.[0] ?? null)} />
    </label>
  )
}

function MeterHistoryView({ now, rows }: { now: Meter; rows: MeterHistory[] }) {
  return (
    <details className="shift-history">
      <summary>Đã sửa {rows.length} lần</summary>
      {rows.map((h, i) => {
        const next = rows[i + 1]?.before ?? now
        const ch = KEYS.filter(({ k }) => h.before[k] !== next[k])
        return (
          <div key={h.id}>
            <b>{new Date(h.changed_at).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })} · {h.changed_by_name || 'Không rõ'}</b>
            {h.reason && <div className="mem-caption">Lý do: {h.reason}</div>}
            {ch.map(({ k, label }) => (
              <div key={k} className="shift-change"><span>{label}</span><span>{h.before[k] == null ? '—' : f2(h.before[k] as number)}</span><span>→</span><span>{next[k] == null ? '—' : f2(next[k] as number)}</span></div>
            ))}
            {ch.length === 0 && <div className="mem-caption">Đổi ảnh</div>}
          </div>
        )
      })}
    </details>
  )
}

/** Lần đầu dùng (chưa có số tháng trước): nhập chỉ số đầu kỳ, lưu vào ngày cuối tháng trước. */
function OpeningForm({ branch, date, cur, onClose, onSaved }: { branch: string; date: string; cur?: Meter; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [e, setE] = useState(cur?.electric == null ? '' : String(cur.electric))
  const [w, setW] = useState(cur?.water == null ? '' : String(cur.water))
  const [err, setErr] = useState('')
  async function go() {
    const en = parse(e); const wn = parse(w)
    if ((en !== null && !Number.isFinite(en)) || (wn !== null && !Number.isFinite(wn))) return setErr('Chỉ số phải là số.')
    if (en === null && wn === null) return setErr('Nhập ít nhất một chỉ số.')
    try {
      const row: Omit<Meter, 'id'> = { branch_id: branch, read_date: date, electric: en, water: wn, electric_photo: cur?.electric_photo ?? null, water_photo: cur?.water_photo ?? null, note: cur?.note ?? '' }
      if (cur) row.edit_reason = 'Nhập số đầu kỳ'
      await saveMeter(row); toast('Đã lưu số đầu kỳ'); onSaved(); onClose()
    } catch (x) { setErr(errText(x)) }
  }
  return (
    <Modal title={`Số đầu kỳ (chỉ số ngày ${vnDate(date)})`} onClose={onClose}>
      <div className="stack">
        <div className="form-grid">
          <div className="field"><label htmlFor="op-e">Chỉ số điện (kWh)</label><input id="op-e" className="input ut-input" inputMode="decimal" value={e} onChange={(x) => setE(x.target.value)} /></div>
          <div className="field"><label htmlFor="op-w">Chỉ số nước (m³)</label><input id="op-w" className="input ut-input" inputMode="decimal" value={w} onChange={(x) => setW(x.target.value)} /></div>
        </div>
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
