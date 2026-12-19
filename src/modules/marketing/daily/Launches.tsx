import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { addDays, num, pct, short, today, vnDate } from '../../../core/format'
import { Modal, errText, useToast } from '../../../core/ui'
import { deleteLaunch, saveLaunch } from './api'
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
export const toneColor = (v: number | null | undefined) => (v == null || v === 0 || !Number.isFinite(v) ? undefined : v > 0 ? 'var(--mem-green)' : 'var(--mem-danger)')

/** Thẻ báo lỗi cho một phần khi hàm tính toán ném lỗi (trang vẫn chạy tiếp). */
export function SectionError({ title, error }: { title: string; error: unknown }) {
  return (
    <div className="mem-card stack" style={{ gap: 10 }}>
      <div className="section-title">{title}</div>
      <div className="alert bad" role="alert"><div><div className="t">Chưa tính được phần này</div><div>{errText(error)}</div></div></div>
    </div>
  )
}

const VERDICT: Record<LaunchResult['verdict'], { label: string; cls: string }> = {
  effective: { label: 'Hiệu quả', cls: 'mem-tag-success' },
  watch: { label: 'Theo dõi', cls: 'mem-tag-warning' },
  weak: { label: 'Chưa hiệu quả', cls: 'mem-tag-danger' },
  too_early: { label: 'Mới ra, chưa đủ 7 ngày', cls: 'mem-tag-neutral' },
}

export interface LaunchEval { launch: Launch; result: LaunchResult | null; error: unknown }

/** Sản phẩm mới: thẻ đo hiệu quả từng món + quản lý danh sách (thêm, sửa, xóa). */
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
    <div className="row" style={{ flexWrap: 'nowrap', gap: 6 }}>
      <button className="mem-btn mem-btn-sm" onClick={() => setEditing(l)}>Sửa</button>
      <button className="mem-btn mem-btn-sm" onClick={() => void remove(l)}>Xóa</button>
    </div>
  )

  return (
    <div className="mem-card stack" style={{ gap: 8 }}>
      <div className="spread">
        <div className="section-title">Sản phẩm mới <span className="mem-caption" style={{ fontWeight: 500 }}>· hiệu quả từ ngày ra mắt đến {ddmm(date)}</span></div>
        {canEdit && <button className="mem-btn mem-btn-sm mem-btn-primary" onClick={() => setEditing('new')}>Thêm sản phẩm mới</button>}
      </div>

      {launchesError ? (
        <div className="alert bad" role="alert"><div><div className="t">Không tải được danh sách sản phẩm mới</div><div>{errText(launchesError)}</div></div></div>
      ) : launches == null ? null : !launches.length ? (
        <div className="empty"><b>Chưa có sản phẩm mới nào</b><div>Khi ra món mới, thêm vào đây (tên, ngày ra mắt, mã món trên iPOS) để theo dõi hiệu quả hằng ngày.</div></div>
      ) : (
        <>
          {evals.length > 0 && <div className="stack" style={{ gap: 8 }}>{evals.map((e) => <LaunchCard key={e.launch.id} ev={e} actions={actions(e.launch)} />)}</div>}
          {others.length > 0 && (
            <div className="table-wrap"><table className="tbl">
              <thead><tr><th>Sản phẩm</th><th>Ngày ra mắt</th><th>Mã món</th><th>Trạng thái</th>{canEdit && <th />}</tr></thead>
              <tbody>{others.map((l) => (
                <tr key={l.id}>
                  <td><b>{l.name}</b>{l.note && <div className="mem-caption">{l.note}</div>}</td>
                  <td data-label="Ngày ra mắt">{vnDate(l.launch_date)}</td>
                  <td data-label="Mã món">{l.item_codes.join(', ')}</td>
                  <td data-label="Trạng thái">{!l.is_active ? <span className="mem-tag mem-tag-neutral">Ngừng theo dõi</span> : <span className="mem-tag mem-tag-neutral">Ra mắt sau ngày đang xem</span>}</td>
                  {canEdit && <td>{actions(l)}</td>}
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </>
      )}
      <div className="mem-caption">Kèm đơn = số phần món mới / số đơn bán lẻ cùng ngày. Doanh thu trước/sau ra mắt chỉ để tham khảo, không chứng minh món mới là nguyên nhân.</div>
      {editing && <LaunchForm initial={editing === 'new' ? null : editing} data={data} date={date} onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  )
}

function LaunchCard({ ev, actions }: { ev: LaunchEval; actions: ReactNode }) {
  const { launch: l, result: r, error } = ev
  const v = r ? VERDICT[r.verdict] : null
  const max = r ? Math.max(0, ...r.series.map((p) => p.qty)) : 0
  const stat = (label: string, value: string, sub?: string) => (
    <div style={{ minWidth: 0 }}><div className="mem-caption" style={{ fontSize: 11 }}>{label}</div><div style={{ fontWeight: 850, fontSize: 16 }}>{value}</div>{sub && <div className="mem-caption" style={{ fontSize: 11 }}>{sub}</div>}</div>
  )
  const n1 = (x: number | null) => (x == null ? '—' : x.toLocaleString('vi-VN', { maximumFractionDigits: 1 }))
  return (
    <div className="stack" style={{ gap: 8, border: '1px solid var(--mem-line)', borderRadius: 12, padding: '10px 12px' }}>
      <div className="spread" style={{ alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 8 }}><b style={{ fontSize: 15 }}>{l.name}</b>{v && <span className={`mem-tag ${v.cls}`}>{v.label}</span>}</div>
          <div className="mem-caption">Ra mắt {vnDate(l.launch_date)}{r ? ` · ngày thứ ${r.days}` : ''} · mã {l.item_codes.join(', ')}</div>
        </div>
        {actions}
      </div>
      {!r ? (
        <div className="alert bad" role="alert"><div><div className="t">Chưa tính được hiệu quả</div><div>{errText(error)}</div></div></div>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
            {stat('Phần/ngày: 7 ngày đầu → gần nhất', `${n1(r.qtyPerDayFirst7)} → ${n1(r.qtyPerDayLast7)}`, `Tổng ${num(r.qtyTotal)} phần · ${short(r.revenueTotal)}`)}
            {stat('Tỉ lệ kèm đơn (7 ngày gần nhất)', r.attachLast7 == null ? '—' : pct(r.attachLast7), r.attachFirst7 == null ? undefined : `7 ngày đầu ${pct(r.attachFirst7)}`)}
            {stat('Hạng doanh thu 7 ngày', r.rankLast7 == null ? '—' : `#${r.rankLast7}`, r.shareLast7 == null ? undefined : `${pct(r.shareLast7)} doanh thu bán lẻ`)}
            {stat('So với mục tiêu', r.vsTarget == null ? '—' : pct(r.vsTarget), l.target_qty_per_day ? `Mục tiêu ${num(l.target_qty_per_day)} phần/ngày` : 'Chưa đặt mục tiêu')}
          </div>
          {r.series.length > 0 && (
            <div>
              <div className="bars" style={{ height: 50, gap: 2 }} role="img" aria-label={`Số phần bán mỗi ngày của ${l.name}`}>
                {r.series.map((p) => (
                  <div key={p.date} className="col" title={`${weekday(p.date)} ${ddmm(p.date)}: ${num(p.qty)} phần · ${short(p.revenue)}${p.attach == null ? '' : ` · kèm ${pct(p.attach)} đơn`}`}>
                    <div className="pair"><div className="b rev" style={{ width: '80%', maxWidth: 14, height: max ? `${(p.qty / max) * 100}%` : 0 }} /></div>
                  </div>
                ))}
              </div>
              <div className="spread mem-caption"><span>{ddmm(r.series[0].date)}</span><span>Số phần/ngày</span><span>{ddmm(r.series[r.series.length - 1].date)}</span></div>
            </div>
          )}
          {r.reasons.length > 0 && <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, columns: '2 320px', columnGap: 24 }}>{r.reasons.map((x, i) => <li key={i}>{x}</li>)}</ul>}
        </>
      )}
    </div>
  )
}

interface ItemOpt { code: string; name: string; firstSeen: string; revenue: number }

function LaunchForm({ initial, data, date, onClose, onSaved }: { initial: Launch | null; data: DailyData; date: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [name, setName] = useState(initial?.name ?? '')
  const [launchDate, setLaunchDate] = useState(initial?.launch_date ?? '')
  const [codes, setCodes] = useState<string[]>(initial?.item_codes ?? [])
  const [target, setTarget] = useState(initial?.target_qty_per_day != null ? String(initial.target_qty_per_day) : '')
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

  const toggle = (c: string) => setCodes((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]))

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setErr('Hãy nhập tên sản phẩm.')
    if (!launchDate) return setErr('Hãy chọn ngày ra mắt.')
    if (launchDate > today()) return setErr('Ngày ra mắt không được sau hôm nay.')
    if (!codes.length) return setErr('Hãy chọn ít nhất một mã món.')
    const t = target.trim() ? Number(target.replace(',', '.')) : null
    if (t != null && (!Number.isFinite(t) || t <= 0)) return setErr('Mục tiêu phần/ngày phải là số lớn hơn 0.')
    setBusy(true); setErr('')
    try {
      await saveLaunch({ id: initial?.id, name: name.trim(), launch_date: launchDate, item_codes: codes, target_qty_per_day: t, note: note.trim(), is_active: active })
      toast('Đã lưu sản phẩm mới'); onSaved(); onClose()
    } catch (e2) { setErr(errText(e2)) } finally { setBusy(false) }
  }

  return (
    <Modal title={initial ? 'Sửa sản phẩm mới' : 'Thêm sản phẩm mới'} onClose={onClose} wide>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <div className="form-grid">
          <div className="field"><label htmlFor="ln-name">Tên sản phẩm</label><input id="ln-name" className="input" placeholder="Ví dụ: Xôi mặn đặc biệt" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="field"><label htmlFor="ln-date">Ngày ra mắt</label><input id="ln-date" type="date" className="input" max={today()} value={launchDate} onChange={(e) => setLaunchDate(e.target.value)} /></div>
        </div>
        <div className="field">
          <span className="lbl">Mã món trên iPOS</span>
          {codes.length > 0 ? (
            <div className="chip-row">{codes.map((c) => (
              <button type="button" key={c} className="chip on" onClick={() => toggle(c)} aria-label={`Bỏ ${c}`}>{c}{byCode.get(c)?.name ? ` · ${byCode.get(c)!.name}` : ''} ✕</button>
            ))}</div>
          ) : <span className="mem-caption">Chưa chọn mã nào. Một sản phẩm có thể gồm nhiều mã (ví dụ size nhỏ, size lớn).</span>}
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
          <div className="field"><label htmlFor="ln-target">Mục tiêu phần/ngày (không bắt buộc)</label><input id="ln-target" className="input" inputMode="decimal" placeholder="Ví dụ: 30" value={target} onChange={(e) => setTarget(e.target.value)} /></div>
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
