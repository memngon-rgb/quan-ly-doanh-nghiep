import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { addDays, num, pct, short, today, vnDate } from '../../../core/format'
import { Modal, errText, useToast } from '../../../core/ui'
import { deleteLaunch, saveLaunch } from './api'
import { C_AVG, C_CUR, C_PREV, GroupBars, Legend, type BarGroup } from './charts'
import { itemCatalog, matchLaunch } from './launchMatch'
import type { DailyData, Launch, LaunchResult } from './types'

/* ---------- Tiện ích hiển thị dùng chung cho Báo cáo ngày ---------- */
const WD = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7']
const WD_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
const dow = (s: string) => new Date(`${s}T00:00:00`).getDay()
/** '2026-12-18' → 'Thứ 6' */
export const weekday = (s: string) => WD[dow(s)]
/** '2026-12-18' → 'T6' */
export const weekdayShort = (s: string) => WD_SHORT[dow(s)]
/** '2026-12-18' → '18/12' */
export const ddmm = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}`
/** +12,5% / −8% (dấu trừ thật) */
export const signedPct = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${pct(Math.abs(v))}`
/** +1,2 tr / −800k */
export const signedShort = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${short(Math.abs(v))}`
/** Tăng = xanh lá, giảm = đỏ (màu rõ, không dùng xanh rừng của thương hiệu vì dễ lẫn với chữ đen). */
export const UP = '#16a34a', DOWN = '#dc2626'
export const toneColor = (v: number | null | undefined) => (v == null || v === 0 || !Number.isFinite(v) ? undefined : v > 0 ? UP : DOWN)

/** Thẻ báo lỗi gọn cho một phần khi hàm tính toán ném lỗi (trang vẫn chạy tiếp). */
export function SectionError({ title, error }: { title: string; error: unknown }) {
  return (
    <div className="mem-card rp-err" role="alert" title={errText(error)}>
      <b>{title}</b><span className="mem-caption">Chưa tính được · {errText(error)}</span>
    </div>
  )
}

const VERDICT: Record<LaunchResult['verdict'], { label: string; cls: string }> = {
  effective: { label: 'Hiệu quả', cls: 'mem-tag-success' },
  watch: { label: 'Theo dõi', cls: 'mem-tag-warning' },
  weak: { label: 'Chưa hiệu quả', cls: 'mem-tag-danger' },
  too_early: { label: 'Chưa đủ 7 ngày', cls: 'mem-tag-neutral' },
}

export interface LaunchEval { launch: Launch; result: LaunchResult | null; error: unknown }

/** Sản phẩm mới: mỗi món một khối gọn (đánh giá, 3 con số, lý do chính) + biểu đồ cột số phần theo ngày + thêm/sửa/xóa. */
export default function Launches({ data, date, launches, launchesError, evals, reload, canEdit }: {
  data: DailyData; date: string; launches: Launch[] | null; launchesError: unknown; evals: LaunchEval[]; reload: () => void; canEdit: boolean
}) {
  const toast = useToast()
  const [editing, setEditing] = useState<Launch | 'new' | null>(null)
  const evaluated = new Set(evals.map((e) => e.launch.id))
  const others = (launches ?? []).filter((l) => !evaluated.has(l.id))

  async function remove(l: Launch) {
    if (!window.confirm(`Xóa “${l.name}” khỏi danh sách sản phẩm mới? Doanh thu của món vẫn giữ nguyên, chỉ bỏ phần đo hiệu quả.`)) return
    try { await deleteLaunch(l.id); toast('Đã xóa'); reload() } catch (e) { toast(errText(e), true) }
  }
  const actions = (l: Launch) => canEdit && (
    <div className="row" style={{ flexWrap: 'nowrap', gap: 4 }}>
      <button className="mem-btn mem-btn-sm" onClick={() => setEditing(l)}>Sửa</button>
      <button className="mem-btn mem-btn-sm" onClick={() => void remove(l)} aria-label={`Xóa ${l.name}`}>Xóa</button>
    </div>
  )

  return (
    <div className="mem-card stack" style={{ gap: 4 }}>
      <div className="spread">
        <div className="section-title" title={`Hiệu quả từ ngày ra mắt đến ${ddmm(date)}. Doanh thu trước/sau ra mắt chỉ để tham khảo, không chứng minh món mới là nguyên nhân.`}>Sản phẩm mới</div>
        {canEdit && <button className="mem-btn mem-btn-sm mem-btn-primary" onClick={() => setEditing('new')}>+ Thêm</button>}
      </div>

      {launchesError ? (
        <div className="mem-caption" role="alert" style={{ color: 'var(--mem-danger)' }}>Không tải được danh sách sản phẩm mới · {errText(launchesError)}</div>
      ) : launches == null ? null : !launches.length ? (
        <div className="mem-caption">Chưa có sản phẩm mới. Chỉ cần ghi tên món và mục tiêu: khi món lên D5, mã iPOS được tự gắn và đánh giá hằng ngày theo mục tiêu.</div>
      ) : (
        <div>
          {evals.map((e) => <LaunchRow key={e.launch.id} ev={e} actions={actions(e.launch)} />)}
          {others.map((l) => (
            <div key={l.id} className="rp-launch rp-launch-off">
              <div style={{ gridArea: 'name', minWidth: 0 }}><b>{l.name}</b> <span className="mem-caption">· {!l.is_active ? 'ngừng theo dõi'
                : !l.item_codes.length ? `chờ món lên D5: sẽ tự gắn mã khi có món mới khớp tên${l.launch_date ? ` (từ ${ddmm(addDays(l.launch_date, -7))})` : ''}`
                : l.launch_date ? `ra mắt ${ddmm(l.launch_date)}, sau kỳ đang xem` : 'chưa có số bán'}{targetText(l)}</span></div>
              <div style={{ gridArea: 'act' }}>{actions(l)}</div>
            </div>
          ))}
        </div>
      )}
      {editing && <LaunchForm initial={editing === 'new' ? null : editing} data={data} date={date} onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  )
}

/** ' · mục tiêu 30 phần/ngày, 1,5 tr/ngày' */
function targetText(l: Launch): string {
  const t = [l.target_qty_per_day ? `${num(l.target_qty_per_day)} phần/ngày` : '', l.target_revenue_per_day ? `${short(l.target_revenue_per_day)}/ngày` : ''].filter(Boolean)
  return t.length ? ` · mục tiêu ${t.join(', ')}` : ''
}

const n1 = (x: number | null) => (x == null ? '—' : x.toLocaleString('vi-VN', { maximumFractionDigits: 1 }))

function LaunchRow({ ev, actions }: { ev: LaunchEval; actions: ReactNode }) {
  const { launch: l, result: r, error } = ev
  const [open, setOpen] = useState(false)
  const v = r ? VERDICT[r.verdict] : null
  const stat = (label: string, value: string, title: string) => <div title={title}><small>{label}</small><b>{value}</b></div>
  return (
    <div className="rp-launch">
      <div style={{ gridArea: 'name', minWidth: 0 }}>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}><b>{l.name}</b>{v && <span className={`mem-tag ${v.cls}`}>{v.label}</span>}</div>
        <div className="mem-caption" title={`Mã ${l.item_codes.join(', ')}${l.note ? ` · ${l.note}` : ''}`}>Ra mắt {l.launch_date ? ddmm(l.launch_date) : '—'}{r ? ` · ngày ${r.days}` : ''} · mã {l.item_codes.join(', ')}{r?.hitDays7 != null ? ` · đạt mục tiêu ${r.hitDays7}/${r.days7} ngày` : ''}</div>
      </div>
      {!r ? (
        <div style={{ gridArea: 'nums' }} className="mem-caption" role="alert">Chưa tính được · {errText(error)}</div>
      ) : (
        <>
          <div className="rp-n3" style={{ gridArea: 'nums' }}>
            {stat('Phần/ngày', n1(r.qtyPerDayLast7), `7 ngày gần nhất. 7 ngày đầu: ${n1(r.qtyPerDayFirst7)} · tổng ${num(r.qtyTotal)} phần, ${short(r.revenueTotal)}${r.rankLast7 != null ? ` · hạng #${r.rankLast7}` : ''}`)}
            {stat('Kèm đơn', r.attachLast7 == null ? '—' : pct(r.attachLast7), `Số phần món mới / số đơn bán lẻ cùng ngày (7 ngày gần nhất)${r.attachFirst7 != null ? ` · 7 ngày đầu ${pct(r.attachFirst7)}` : ''}`)}
            {stat('Mục tiêu', r.vsTargetAll == null ? '—' : pct(Math.round(r.vsTargetAll * 100) / 100),
              r.vsTargetAll == null ? 'Chưa đặt mục tiêu: đánh giá theo hạng doanh thu và tỉ lệ kèm đơn'
                : `TB 7 ngày gần nhất so với mục tiêu${targetText(l)}${r.hitDays7 != null ? ` · đạt ${r.hitDays7}/${r.days7} ngày` : ''}`)}
          </div>
          <div style={{ gridArea: 'chart', minWidth: 0 }}><DayChart r={r} l={l} /></div>
          <div style={{ gridArea: 'why', fontSize: 12.5, color: '#4a5d55', minWidth: 0 }} title={r.reasons.join('\n')}>
            {r.reasons[0] ?? ''}
            <button className="rp-more" onClick={() => setOpen((o) => !o)} aria-expanded={open}>{open ? 'Thu gọn' : 'Bảng số'}</button>
            {open && <ul style={{ margin: '2px 0 0', paddingLeft: 16 }}>{r.reasons.slice(1).map((x, i) => <li key={i}>{x}</li>)}</ul>}
          </div>
        </>
      )}
      <div style={{ gridArea: 'act' }}>{actions}</div>
      {open && r && <div style={{ gridColumn: '1 / -1' }}><DayTable r={r} l={l} /></div>}
    </div>
  )
}

/** Số ngày vẽ: tối đa 30 ngày gần nhất; món mới ra mắt vẫn chừa đủ 14 ngày để cột không bị giãn quá thưa. */
const CHART_MAX = 30, CHART_MIN = 14

/** Biểu đồ cột số phần bán từng ngày, vạch ngang = mục tiêu phần/ngày. */
function DayChart({ r, l }: { r: LaunchResult; l: Launch }) {
  const pts = r.series.slice(-CHART_MAX)
  if (!pts.length) return <span className="mem-caption">Chưa có số theo ngày.</span>
  const tq = l.target_qty_per_day ?? null
  const last = pts[pts.length - 1].date
  const pad = Math.max(0, CHART_MIN - pts.length)
  const before: BarGroup[] = Array.from({ length: pad }, (_, i) => addDays(pts[0].date, i - pad))
    .map((d) => ({ key: d, label: weekdayShort(d), sub: ddmm(d), bars: [{ v: null, color: C_PREV }], info: <><b>{weekdayShort(d)} {ddmm(d)}</b>: <span className="m">chưa ra mắt</span></> }))
  const groups: BarGroup[] = [...before, ...pts.map((p) => ({
    key: p.date, label: weekdayShort(p.date), sub: ddmm(p.date), hl: p.date === last, na: !p.hasData, showTop: true, tick: tq,
    bars: [{ v: p.hasData ? p.qty : null, color: p.date === last ? C_CUR : C_PREV }],
    top: p.hasData ? num(p.qty) : undefined,
    info: <><b>{weekdayShort(p.date)} {ddmm(p.date)}</b>: {!p.hasData ? <span className="m">chưa có số</span>
      : <><b>{num(p.qty)} phần</b><span className="m"> · {short(p.revenue)}{p.attach != null ? ` · kèm đơn ${pct(p.attach)}` : ''}{tq ? ` · ${pct(Math.round((p.qty / tq) * 100) / 100)} mục tiêu` : ''}</span></>}</>,
  }))]
  return (
    <div className="stack" style={{ gap: 2 }}>
      <Legend items={[{ label: 'Ngày mới nhất', color: C_CUR }, { label: 'Ngày khác', color: C_PREV }, ...(tq ? [{ label: `Mục tiêu ${num(tq)} phần/ngày`, color: C_AVG, kind: 'tick' as const }] : [])]} />
      <GroupBars groups={groups} height={170} fmt={num} ariaLabel={`Số phần ${l.name} bán theo ngày`} />
    </div>
  )
}

/** Từng ngày (14 ngày gần nhất): số phần, doanh thu, % mục tiêu, đạt hay không. */
function DayTable({ r, l }: { r: LaunchResult; l: Launch }) {
  const rows = r.series.slice(-14).reverse()
  const tq = l.target_qty_per_day ?? null, tr = l.target_revenue_per_day ?? null
  if (!rows.length) return null
  return (
    <div className="table-wrap" style={{ marginTop: 4 }}><table className="tbl keep" style={{ fontSize: 12 }}>
      <thead><tr><th>Ngày</th><th className="num">Phần</th><th className="num">Doanh thu</th>
        {tq != null && <th className="num">% mục tiêu phần</th>}{tr != null && <th className="num">% mục tiêu DT</th>}
        {(tq != null || tr != null) && <th>Kết quả</th>}</tr></thead>
      <tbody>{rows.map((p) => (
        <tr key={p.date}>
          <td style={{ whiteSpace: 'nowrap' }}>{weekdayShort(p.date)} {ddmm(p.date)}</td>
          <td className="num">{p.hasData ? num(p.qty) : '—'}</td>
          <td className="num">{p.hasData ? short(p.revenue) : '—'}</td>
          {tq != null && <td className="num">{p.hasData ? pct(Math.round((p.qty / tq) * 100) / 100) : '—'}</td>}
          {tr != null && <td className="num">{p.hasData ? pct(Math.round((p.revenue / tr) * 100) / 100) : '—'}</td>}
          {(tq != null || tr != null) && <td>{p.hit == null ? <span className="mem-caption">chưa có số</span> : p.hit
            ? <span className="mem-tag mem-tag-success">Đạt</span> : <span className="mem-tag mem-tag-danger">Chưa đạt</span>}</td>}
        </tr>
      ))}</tbody>
    </table></div>
  )
}

interface ItemOpt { code: string; name: string; firstSeen: string; revenue: number }

function LaunchForm({ initial, data, date, onClose, onSaved }: { initial: Launch | null; data: DailyData; date: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [name, setName] = useState(initial?.name ?? '')
  const [launchDate, setLaunchDate] = useState(initial?.launch_date ?? '')
  const [codes, setCodes] = useState<string[]>(initial?.item_codes ?? [])
  const [target, setTarget] = useState(initial?.target_qty_per_day != null ? String(initial.target_qty_per_day) : '')
  const [targetRev, setTargetRev] = useState(initial?.target_revenue_per_day != null ? String(initial.target_revenue_per_day) : '')
  const [note, setNote] = useState(initial?.note ?? '')
  const [active, setActive] = useState(initial?.is_active ?? true)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const recent = addDays(date, -45)
  const opts = useMemo(() => {
    const m = new Map<string, ItemOpt>()
    for (const it of data.items) {
      const o = m.get(it.item_code)
      if (!o) m.set(it.item_code, { code: it.item_code, name: it.item_name ?? '', firstSeen: it.sale_date, revenue: it.revenue })
      else {
        o.revenue += it.revenue
        if (it.sale_date < o.firstSeen) o.firstSeen = it.sale_date
        if (!o.name && it.item_name) o.name = it.item_name
      }
    }
    // Món mới xuất hiện trong 45 ngày gần nhất lên đầu, sau đó theo doanh thu
    return [...m.values()].sort((a, b) => Number(b.firstSeen >= recent) - Number(a.firstSeen >= recent) || b.revenue - a.revenue)
  }, [data.items, recent])
  const byCode = useMemo(() => new Map(opts.map((o) => [o.code, o])), [opts])
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return opts.filter((o) => !codes.includes(o.code) && (!s || o.code.toLowerCase().includes(s) || o.name.toLowerCase().includes(s))).slice(0, 40)
  }, [opts, q, codes])

  // Món mới trên D5 khớp tên đang gõ (gợi ý; để trống mã thì hệ thống tự gắn khi món xuất hiện)
  const suggest = useMemo(() => {
    if (name.trim().length < 3 || !data.items.length) return null
    let from = data.items[0].sale_date
    for (const r of data.items) if (r.sale_date < from) from = r.sale_date
    return matchLaunch({ name, launch_date: launchDate || null, created_at: initial?.created_at ?? new Date().toISOString() }, itemCatalog(data.items), from)
  }, [name, launchDate, data.items, initial?.created_at])
  const toggle = (c: string) => setCodes((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setErr('Hãy nhập tên sản phẩm.')
    const t = target.trim() ? Number(target.replace(',', '.')) : null
    if (t != null && (!Number.isFinite(t) || t <= 0)) return setErr('Mục tiêu phần/ngày phải là số lớn hơn 0.')
    // Doanh thu: cho gõ 1500000, 1.500.000 hoặc 1,5tr
    const rv = targetRev.trim().toLowerCase().replace(/\s/g, '')
    const tr = !rv ? null : /tr$|triệu$/.test(rv) ? Number(rv.replace(/(tr|triệu)$/, '').replace(',', '.')) * 1e6 : /k$/.test(rv) ? Number(rv.slice(0, -1).replace(',', '.')) * 1e3 : Number(rv.replace(/[.,]/g, ''))
    if (tr != null && (!Number.isFinite(tr) || tr <= 0)) return setErr('Mục tiêu doanh thu/ngày phải là số lớn hơn 0 (ví dụ 1500000 hoặc 1,5tr).')
    setBusy(true); setErr('')
    try {
      await saveLaunch({ id: initial?.id, name: name.trim(), launch_date: launchDate || null, item_codes: codes, target_qty_per_day: t, target_revenue_per_day: tr, note: note.trim(), is_active: active })
      toast('Đã lưu sản phẩm mới'); onSaved(); onClose()
    } catch (e2) { setErr(errText(e2)) } finally { setBusy(false) }
  }

  return (
    <Modal title={initial ? 'Sửa sản phẩm mới' : 'Thêm sản phẩm mới'} onClose={onClose} wide>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <div className="form-grid">
          <div className="field"><label htmlFor="ln-name">Tên sản phẩm</label><input id="ln-name" className="input" placeholder="Ví dụ: Xôi mặn đặc biệt" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="field"><label htmlFor="ln-date">Ngày ra mắt (để trống = ngày bán đầu tiên)</label><input id="ln-date" type="date" className="input" max={today()} value={launchDate} onChange={(e) => setLaunchDate(e.target.value)} /></div>
        </div>
        <div className="field">
          <span className="lbl">Mã món trên iPOS (không bắt buộc)</span>
          {!codes.length && (suggest
            ? <div className="alert" style={{ padding: '6px 10px' }}>Khớp tên trên D5: <b>{suggest.codes.map((c, i) => `${c} · ${suggest.names[i]}`).join('; ')}</b> (bán từ {vnDate(suggest.firstSeen)}).
                <button type="button" className="mem-btn mem-btn-sm" style={{ marginLeft: 8 }} onClick={() => setCodes(suggest.codes)}>Dùng mã này</button></div>
            : <span className="mem-caption">Để trống được: khi món mới có tên khớp xuất hiện trên D5, mã sẽ được tự gắn.</span>)}
          {codes.length > 0 ? (
            <div className="chip-row">{codes.map((c) => (
              <button type="button" key={c} className="chip on" onClick={() => toggle(c)} aria-label={`Bỏ ${c}`}>{c}{byCode.get(c)?.name ? ` · ${byCode.get(c)!.name}` : ''} ✕</button>
            ))}</div>
          ) : null}
          <input className="input" placeholder="Tìm theo tên hoặc mã món" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm món" />
          <div className="chip-row" style={{ maxHeight: 190, overflowY: 'auto', padding: 2 }}>
            {shown.map((o) => (
              <button type="button" key={o.code} className="chip" onClick={() => toggle(o.code)} title={`Bán lần đầu trong dữ liệu: ${vnDate(o.firstSeen)}`}>
                <b>{o.code}</b>{o.name ? ` · ${o.name}` : ''}{o.firstSeen >= recent && <span className="mem-tag mem-tag-success" style={{ marginLeft: 6, padding: '2px 6px' }}>Mới {ddmm(o.firstSeen)}</span>}
              </button>
            ))}
            {!shown.length && <span className="mem-caption">{opts.length ? 'Không có món nào khớp.' : 'Chưa có dữ liệu món trong khoảng đang tải.'}</span>}
          </div>
          <span className="mem-caption">Món bắt đầu bán trong 45 ngày gần nhất được đưa lên đầu.</span>
        </div>
        <div className="form-grid">
          <div className="field"><label htmlFor="ln-target">Mục tiêu phần/ngày</label><input id="ln-target" className="input" inputMode="decimal" placeholder="Ví dụ: 30" value={target} onChange={(e) => setTarget(e.target.value)} /></div>
          <div className="field"><label htmlFor="ln-target-rev">Mục tiêu doanh thu/ngày</label><input id="ln-target-rev" className="input" placeholder="Ví dụ: 1,5tr" value={targetRev} onChange={(e) => setTargetRev(e.target.value)} /></div>
          <label className="row" style={{ cursor: 'pointer', alignSelf: 'end', minHeight: 40 }}><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Đang theo dõi</label>
        </div>
        <div className="field"><label htmlFor="ln-note">Ghi chú</label><textarea id="ln-note" className="input" placeholder="Giá bán, chương trình kèm theo, kênh đẩy..." value={note} onChange={(e) => setNote(e.target.value)} /></div>
        {err && <div className="alert bad" role="alert">{err}</div>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="mem-btn" onClick={onClose}>Hủy</button>
          <button className="mem-btn mem-btn-primary" disabled={busy}>{busy ? 'Đang lưu...' : 'Lưu'}</button>
        </div>
      </form>
    </Modal>
  )
}
