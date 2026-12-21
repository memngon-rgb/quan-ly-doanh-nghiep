import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../core/auth'
import { exportXlsx } from '../../core/excel'
import { addDays, money, monthRange, shiftMonth, today } from '../../core/format'
import { DateRangePicker, type Range } from '../../core/DateRange'
import { IconDownload } from '../../core/icons'
import { ErrorBox, Loading, Modal, MoneyInput, PageHead, errText, useAsync, useToast } from '../../core/ui'
import { loadDoc, loadFoodByUnit, loadLive, pnlTableMissing, saveDoc, type ActualData } from './pnl/api'
import { Matrix, fmt, tone } from './pnl/Matrix'
import { BreakEven } from './pnl/BreakEven'
import { useSearchParams } from 'react-router-dom'
import { INPUT_ROWS, MODE_LABEL, compute, defaultDrivers, key, lineOf, need, type Drivers, type Live, type LineDriver, type Mode, type Result } from './pnl/model'
import { ROWS, STORES, UNITS, UNIT_LABEL, computeTotals, total, val, type Unit, type Values } from './pnl/template'

type View = 'table' | 'days' | 'be'
const mLabel = (p: string) => `T${Number(p.slice(5, 7))}/${p.slice(0, 4)}`
const dLabel = (d: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '—')

export default function PnL() {
  const { branches, can } = useAuth()
  const toast = useToast()
  // mặc định: từ đầu tháng đến hôm qua (số D5 về sáng hôm sau)
  const [range, setRange] = useState<Range>(() => { const y = addDays(today(), -1); return { from: `${y.slice(0, 7)}-01`, to: y } })
  const period = range.to.slice(0, 7)
  const from = range.from < `${period}-01` ? `${period}-01` : range.from
  const to = range.to > monthRange(period).to ? monthRange(period).to : range.to
  const basePeriod = shiftMonth(period, -1)
  const [params] = useSearchParams()
  const [view, setView] = useState<View>(() => (params.get('view') === 'be' ? 'be' : 'table'))
  const [lockOpen, setLockOpen] = useState(false)
  const [costOpen, setCostOpen] = useState(false)

  const docs = useAsync(async () => {
    const [actual, drv, own] = await Promise.all([loadDoc<ActualData>('actual', basePeriod), loadDoc<Drivers>('drivers', period), loadDoc<ActualData>('actual', period)])
    return { actual, drv, own }
  }, [period, basePeriod])
  const brKey = branches.map((b) => b.id).join()
  // số thu chi, doanh thu tải trước; giá vốn từng món tải sau (lâu nhất). Tháng đã có P&L trên web thì không cần giá vốn
  const liveBase = useAsync(async () => (docs.data ? loadLive(period, branches, false) : null), [docs.data, brKey])
  const food = useAsync(async () => (docs.data && !docs.data.own ? loadFoodByUnit(period, branches) : null), [docs.data, brKey])
  const live = useMemo(() => ({
    ...liveBase,
    data: liveBase.data && food.data ? { ...liveBase.data, food: food.data.food, foodMissing: food.data.missing } : liveBase.data,
  }), [liveBase, food.data])
  const foodLoading = !!docs.data && !docs.data.own && food.loading

  const [drivers, setDrivers] = useState<Drivers>(() => defaultDrivers(period))
  useEffect(() => {
    if (!docs.data) return
    const saved = docs.data.drv?.data
    // ngày chốt luôn tự lấy theo ngày cuối có doanh thu; một cách tính duy nhất
    setDrivers(saved ? { ...defaultDrivers(period), ...saved, cutoff: undefined, scenario: 'base' } : defaultDrivers(period))
  }, [docs.data, period])

  const base = useMemo(() => (docs.data?.actual?.data.values ? computeTotals(docs.data.actual.data.values) : null), [docs.data])
  const res = useMemo(() => (live.data ? compute(live.data, drivers, base) : null), [live.data, drivers, base])

  async function saveDrivers(next: Drivers) {
    const n = { ...next, updatedAt: new Date().toISOString() }
    try {
      const where = await saveDoc<Drivers>({ period, kind: 'drivers', status: 'draft', data: n, source: 'web' })
      setDrivers(n)
      toast(where === 'db' ? 'Đã lưu chi phí.' : 'Đã lưu trong trình duyệt này (chưa chạy migration 0051).')
    } catch (e) { toast(errText(e), true); throw e }
  }

  if (docs.loading || live.loading || (!docs.error && !live.error && !live.data)) return <Loading />
  if (docs.error || live.error || !res || !live.data) return <ErrorBox error={docs.error ?? live.error} retry={() => { docs.reload(); liveBase.reload(); food.reload() }} />

  const units = UNITS.filter((u) => !drivers.closed.includes(u))
  const be = need(res, live.data, drivers, base, 'ALL', 0)
  const picked = res.days.filter((d) => d.date >= from && d.date <= to)
  // P&L tháng này đã có trên web (bản tạm hoặc đã chốt): chọn cả tháng thì hiện đúng số đó
  const own = docs.data?.own ?? null
  const locked = own?.data.values ? computeTotals(own.data.values) : null
  const isLocked = own?.status === 'locked'
  // tháng đã có P&L trên web chỉ có số cả tháng: chọn ngày nào trong tháng cũng hiện số cả tháng
  const sel = locked ?? sumDays(picked)
  // chỉ chốt khi chị bấm: tháng đã qua, chưa chốt, và có bản tạm hoặc đủ số thật đến ngày cuối
  const canLock = can('finance.settings') && !isLocked && period < today().slice(0, 7) && (!!locked || res.remaining.length === 0)
  const nAct = picked.filter((d) => d.actual).length
  const nFc = picked.length - nAct
  const views: [View, string][] = [['table', 'Bảng P&L'], ['days', 'Từng ngày'], ['be', 'Dự tính']]

  return (
    <div className="stack">
      <PageHead
        title={`P&L ${mLabel(period)}`}
        controls={<>
          <DateRangePicker value={range} onChange={setRange} />
          {!locked && <div className="seg">{views.map(([v, l]) => <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{l}</button>)}</div>}
        </>}
        right={<>
          {can('finance.settings') && !locked && <button className="mem-btn" onClick={() => setCostOpen(true)}>Sửa chi phí</button>}
          {canLock && <button className="mem-btn mem-btn-primary" onClick={() => setLockOpen(true)}>Chốt</button>}
          <button className="mem-btn" onClick={() => void exportMatrix(sel, units, `pnl-${from}-${to}`)}><IconDownload /> Excel</button>
        </>}
      />

      {(view !== 'be' || locked) && <div className="pnl-line">
        {locked
          ? <>P&L {mLabel(period)} {isLocked ? 'đã chốt' : 'bản tạm, chưa chốt'} · Lãi/lỗ cả tháng: </>
          : <>Lãi/lỗ {dLabel(from)}–{dLabel(to)}: </>}
        <b className={tone(total(sel, 'lai_lo'))}>{money(total(sel, 'lai_lo'))}</b>
        {nFc > 0 && !locked && <span className="mem-caption"> ({nAct ? `${nAct} ngày số thật, ` : ''}{nFc} ngày dự kiến — số thật đến {dLabel(res.cutoff)})</span>}
        {foodLoading && <span className="mem-caption"> · đang tải giá vốn theo món, tạm tính theo % tháng trước</span>}
        {res.remaining.length > 0 && !locked && <> · Còn {res.remaining.length} ngày, mỗi ngày cần bán <b>{be.perDay == null ? '—' : be.perDay === 0 ? 'đã đủ hoà vốn' : money(be.perDay)}</b> để cả tháng hoà vốn</>}
      </div>}
      {view === 'be' && !locked && foodLoading && <div className="pnl-line mem-caption">Đang tải giá vốn theo món, số tạm tính theo % tháng trước…</div>}
      {range.from < `${period}-01` && !locked && <div className="pnl-line warn">P&L tính theo từng tháng: đang hiện {dLabel(from)}–{dLabel(to)}.</div>}
      {!base && !locked && (
        <div className="pnl-line warn">
          Chưa có định phí (thuê nhà, lương…) vì P&L {mLabel(basePeriod)} chưa chốt trên web — lãi đang cao hơn thực tế.
          {pnlTableMissing() ? ' Cần chạy migration 0051 trong Supabase.' : ' Nhập tạm các khoản ở “Sửa chi phí”.'}
        </div>
      )}

      <div className="mem-card pnl-card">
        {(view === 'table' || locked) && <Matrix v={sel} units={units} hideZero />}
        {view === 'days' && !locked && <DayTable days={picked} />}
        {view === 'be' && !locked && <BreakEven res={res} live={live.data} drivers={drivers} base={base} />}
      </div>

      {costOpen && <CostModal res={res} drivers={drivers} live={live.data} base={base} onSave={saveDrivers} onClose={() => setCostOpen(false)} />}
      {lockOpen && <LockModal period={period} month={own?.data.values ?? res.month} source={own?.source ?? 'web'} onClose={() => setLockOpen(false)} onSaved={() => { setLockOpen(false); docs.reload() }} />}
    </div>
  )
}

/* ============================== TỪNG NGÀY ============================== */
/** Cộng các ngày đã chọn thành một bảng P&L */
function sumDays(days: Result['days']): Values {
  const out: Values = {}
  for (const d of days) for (const id of Object.keys(d.v)) for (const u of UNITS) {
    const n = d.v[id]?.[u]
    if (n) (out[id] ??= {})[u] = (out[id][u] ?? 0) + n
  }
  return out
}

function DayTable({ days }: { days: Result['days'] }) {
  let cum = 0
  return (
    <div className="table-wrap">
      <table className="tbl keep hc pnl-day">
        <thead><tr><th>Ngày</th><th>Doanh thu</th><th>Giá vốn</th><th>Chi phí</th><th>VAT</th><th>Lãi/lỗ</th><th>Cộng dồn</th></tr></thead>
        <tbody>
          {days.map((d) => {
            const r = total(d.v, 'lai_lo')
            cum += r
            return (
              <tr key={d.date} className={d.actual ? '' : 'pnl-fc-row'}>
                <td className="nowrap">{dLabel(d.date)}{!d.actual && <span className="pnl-mini">dự kiến</span>}</td>
                <td className="num">{fmt(total(d.v, 'net'))}</td>
                <td className="num">{fmt(total(d.v, 'S2'))}</td>
                <td className="num">{fmt(total(d.v, 'S3') + total(d.v, 'S4'))}</td>
                <td className="num">{fmt(total(d.v, 'vat_pay'))}</td>
                <td className={`num ${tone(r)}`}><b>{fmt(r)}</b></td>
                <td className={`num ${tone(cum)}`}>{fmt(cum)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/* ============================== SỬA CHI PHÍ ============================== */
function CostModal({ res, drivers, live, base, onSave, onClose }: { res: Result; drivers: Drivers; live: Live; base: Values | null; onSave: (d: Drivers) => Promise<void>; onClose: () => void }) {
  const [unit, setUnit] = useState<Unit>('CL')
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(false)
  // bản nháp trong hộp: chỉ áp dụng khi bấm Lưu, bấm Huỷ là bỏ
  const [draft, setDraft] = useState<Drivers>(drivers)
  const changed = JSON.stringify(draft.lines) !== JSON.stringify(drivers.lines) || draft.closed.join() !== drivers.closed.join()
  const setLine = (line: string, u: Unit, L: LineDriver | null) => setDraft((d) => {
    const lines = { ...d.lines }
    if (L) lines[key(line, u)] = { mode: L.mode, value: L.value, source: 'Chị sửa' }; else delete lines[key(line, u)]
    return { ...d, lines }
  })
  /** doanh thu gồm thuế cả tháng của đơn vị: dùng để quy tiền ↔ % */
  const rev = val(res.month, 'net', unit)
  const isPct = (m: Mode) => m === 'pct' || m === 'foodcost'
  const changeMode = (line: string, L: LineDriver, mode: Mode) => {
    let value = L.value
    if (isPct(L.mode) && !isPct(mode)) value = Math.round(L.value * rev)
    else if (!isPct(L.mode) && isPct(mode)) value = rev ? L.value / rev : 0
    setLine(line, unit, { ...L, mode, value })
  }
  const rows = INPUT_ROWS.filter((r) => !r.id.startsWith('dau_tu.') && !r.id.startsWith('tra_no.'))
    // dòng của bếp tổng không hiện ở cửa hàng
    .filter((r) => !(STORES.includes(unit) && r.group === 'bep'))
    .filter((r) => all || (base && Math.round(val(base, r.id, unit))) || Math.round(val(res.month, r.id, unit)) || draft.lines[key(r.id, unit)])
  async function save() {
    setBusy(true)
    try { await onSave(draft); onClose() } finally { setBusy(false) }
  }
  return (
    <Modal title="Sửa chi phí" onClose={onClose} wide>
      <div className="stack">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="chip-row">{UNITS.map((u) => <button key={u} className={`chip ${unit === u ? 'on' : ''}`} onClick={() => setUnit(u)}>{UNIT_LABEL[u]}</button>)}</div>
          <label className="mem-caption"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Hiện cả khoản trống</label>
        </div>
        <div className="table-wrap">
          <table className="tbl keep hc pnl-drv">
            <thead><tr><th>Khoản</th><th>Tháng trước</th><th>Cách tính</th><th>Số dùng</th><th /></tr></thead>
            <tbody>
              {rows.map((row) => {
                const L = lineOf(row.id, unit, base, live, draft)
                const modes = (Object.keys(MODE_LABEL) as Mode[]).filter((m) => (m !== 'foodcost' || row.id === 'nvl') && (!isPct(m) || rev > 0 || isPct(L.mode)))
                return (
                  <tr key={row.id}>
                    <td className="nowrap">{row.label}</td>
                    <td className="num">{fmt(base ? val(base, row.id, unit) : 0)}</td>
                    <td>
                      <select className="input" value={L.mode} onChange={(e) => changeMode(row.id, L, e.target.value as Mode)}>
                        {modes.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
                      </select>
                    </td>
                    <td className="num" style={{ minWidth: 140 }}>
                      {isPct(L.mode)
                        ? <PctInput value={L.value} onChange={(x) => setLine(row.id, unit, { ...L, value: x })} />
                        : <MoneyInput value={Math.round(L.value)} onChange={(x) => setLine(row.id, unit, { ...L, value: x })} />}
                    </td>
                    <td>{L.custom && <button className="mem-btn mem-btn-sm" onClick={() => setLine(row.id, unit, null)}>Bỏ sửa</button>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="row" style={{ alignItems: 'center' }}>
          <span className="mem-caption">Cửa hàng đóng cửa:</span>
          {STORES.map((u) => <button key={u} className={`chip ${draft.closed.includes(u) ? 'on' : ''}`} onClick={() => setDraft((d) => ({ ...d, closed: d.closed.includes(u) ? d.closed.filter((x) => x !== u) : [...d.closed, u] }))}>{UNIT_LABEL[u]}</button>)}
        </div>
        <div className="mem-caption">% tính trên doanh thu gồm thuế cả tháng của {UNIT_LABEL[unit]}{rev ? ` (${money(rev)})` : ''}; đổi cách tính thì số tự quy đổi.</div>
        <div className="row" style={{ justifyContent: 'flex-end', alignItems: 'center' }}>
          <div className="row">
            <button className="mem-btn" onClick={onClose}>Huỷ</button>
            <button className="mem-btn mem-btn-primary" disabled={!changed || busy} onClick={() => void save()}>Lưu</button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

function PctInput({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const [txt, setTxt] = useState((value * 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 }))
  useEffect(() => { setTxt((value * 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 })) }, [value])
  return (
    <div className="pnl-pct-in">
      <input className="input" inputMode="decimal" value={txt} onChange={(e) => setTxt(e.target.value)}
        onBlur={() => { const n = Number(txt.replace(/\./g, '').replace(',', '.')); if (Number.isFinite(n)) onChange(n / 100) }} />
      <span>%</span>
    </div>
  )
}

/* ============================== CHỐT THÁNG ============================== */
function LockModal({ period, month, source, onClose, onSaved }: { period: string; month: Values; source: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const v = computeTotals(month)
  async function save() {
    setBusy(true)
    try {
      const where = await saveDoc<ActualData>({ period, kind: 'actual', status: 'locked', data: { values: month, title: `P&L ${mLabel(period)}`, importedAt: new Date().toISOString() }, source })
      toast(where === 'db' ? `Đã chốt P&L ${mLabel(period)}.` : `Đã lưu P&L ${mLabel(period)} trong trình duyệt này.`)
      onSaved()
    } catch (e) { toast(errText(e), true) } finally { setBusy(false) }
  }
  return (
    <Modal title={`Chốt P&L ${mLabel(period)}`} onClose={onClose}>
      <div className="stack">
        <div>Doanh thu gồm thuế <b>{money(total(v, 'net'))}</b> · Lãi/lỗ <b className={tone(total(v, 'lai_lo'))}>{money(total(v, 'lai_lo'))}</b></div>
        <div className="mem-caption">Số cả tháng đang hiện trên bảng sẽ thành P&L chính thức của {mLabel(period)} và làm định phí cho {mLabel(shiftMonth(period, 1))}. Trước khi chốt, nhập số thật (lương, giá vốn kiểm kho, hoá đơn điện nước…) ở “Sửa chi phí”. Đã chốt thì không sửa trên web được.</div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="mem-btn" onClick={onClose}>Huỷ</button>
          <button className="mem-btn mem-btn-primary" disabled={busy} onClick={() => void save()}>Chốt</button>
        </div>
      </div>
    </Modal>
  )
}

async function exportMatrix(v: Values, units: Unit[], name: string) {
  const heads = ['Hạng mục', 'Toàn công ty', ...units.map((u) => UNIT_LABEL[u])]
  const rows = ROWS.filter((r) => r.kind !== 'info').map((r) => [r.label, Math.round(total(v, r.id)), ...units.map((u) => Math.round(val(v, r.id, u)))])
  await exportXlsx(name, heads, rows)
}
