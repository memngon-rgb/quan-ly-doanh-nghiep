import { useMemo, useRef, useState } from 'react'
import { addDays, monthRange, num, shiftMonth, thisMonth, today, vnDate } from '../../core/format'
import { Empty, ErrorBox, Loading, Modal, errText, useAsync, useToast } from '../../core/ui'
import { deletePost, findExistingPosts, listPosts, mergePostNumbers, postKey, upsertPosts } from './api'
import type { SocialPost } from './daily/types'
import { looksLikeMetricool, normUrl, parseCsv, parseMetricool, type Cell } from './metricool'

const NUMS = [
  { key: 'views', label: 'Xem' }, { key: 'likes', label: 'Like' }, { key: 'shares', label: 'Share' },
  { key: 'saves', label: 'Lưu' }, { key: 'comments', label: 'BL' },
] as const
const dash = (v: number | null) => (v == null ? '—' : num(v))

/** Bài đăng social từng bài: lọc theo khoảng ngày + nền tảng, nhập từ file Metricool (.csv/.xlsx) hoặc Content Planner (.xlsx). */
export default function SocialPosts({ canEdit }: { canEdit: boolean }) {
  const toast = useToast()
  const [from, setFrom] = useState(() => addDays(today(), -89))
  const [to, setTo] = useState(today)
  const [plat, setPlat] = useState('')
  const [importing, setImporting] = useState<ImportPlan | null>(null)
  const [reading, setReading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const d = useAsync(() => listPosts(from, to), [from, to])

  const platforms = useMemo(() => [...new Set((d.data ?? []).map((p) => p.platform))].sort(), [d.data])
  const rows = useMemo(() => (d.data ?? []).filter((p) => !plat || p.platform === plat)
    .sort((a, b) => (a.post_date < b.post_date ? 1 : a.post_date > b.post_date ? -1 : a.platform.localeCompare(b.platform))), [d.data, plat])
  const total = useMemo(() => {
    const t: Record<string, number | null> = {}
    for (const m of NUMS) { const v = rows.filter((r) => r[m.key] != null); t[m.key] = v.length ? v.reduce((s, r) => s + r[m.key]!, 0) : null }
    return t
  }, [rows])

  const lastMonth = monthRange(shiftMonth(thisMonth(), -1))
  const quick = [
    { label: '90 ngày', from: addDays(today(), -89), to: today() },
    { label: 'Tháng này', from: monthRange(thisMonth()).from, to: today() },
    { label: 'Tháng trước', from: lastMonth.from, to: lastMonth.to },
  ]

  async function pick(files: FileList | null) {
    if (!files?.length) return
    setReading(true)
    try { setImporting(await planImport([...files])) } catch (e) { toast(errText(e), true) } finally { setReading(false); if (fileRef.current) fileRef.current.value = '' }
  }
  async function remove(p: SocialPost) {
    if (!p.id || !window.confirm(`Xóa bài ${p.platform} ngày ${vnDate(p.post_date)}?\n${p.title.slice(0, 80)}`)) return
    try { await deletePost(p.id); toast('Đã xóa'); d.reload() } catch (e) { toast(errText(e), true) }
  }

  return (
    <div className="stack">
      <div className="spread">
        <div className="row">
          <input className="input" type="date" style={{ width: 'auto' }} value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} aria-label="Từ ngày" />
          <span>–</span>
          <input className="input" type="date" style={{ width: 'auto' }} value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} aria-label="Đến ngày" />
        </div>
        {canEdit && (
          <div className="row">
            <button className="mem-btn mem-btn-primary" disabled={reading} onClick={() => fileRef.current?.click()}>{reading ? 'Đang đọc file...' : 'Nhập file Metricool'}</button>
            <input ref={fileRef} type="file" accept=".csv,.xlsx" multiple hidden aria-label="Chọn file Metricool hoặc Content Planner" onChange={(e) => void pick(e.target.files)} />
          </div>
        )}
      </div>
      <div className="chip-row">
        {quick.map((q) => <button key={q.label} className={`chip ${from === q.from && to === q.to ? 'on' : ''}`} onClick={() => { setFrom(q.from); setTo(q.to) }}>{q.label}</button>)}
      </div>
      {platforms.length > 1 && (
        <div className="chip-row" role="group" aria-label="Lọc nền tảng">
          <button className={`chip ${plat === '' ? 'on' : ''}`} onClick={() => setPlat('')}>Tất cả</button>
          {platforms.map((p) => <button key={p} className={`chip ${plat === p ? 'on' : ''}`} onClick={() => setPlat(p)}>{p}</button>)}
        </div>
      )}
      {canEdit && <span className="mem-caption">Metricool → Phân tích → chọn mạng (Facebook, Instagram, TikTok, Threads) → Bài đăng → tải CSV, chọn được nhiều file một lần. Nhập lại bất cứ lúc nào: trùng bài thì chỉ cập nhật số. Vẫn nhận file Content Planner .xlsx.</span>}

      {d.loading && !d.data ? <Loading /> : d.error ? <ErrorBox error={d.error} retry={d.reload} /> : rows.length === 0 ? (
        <Empty title="Chưa có bài đăng trong khoảng này" hint={canEdit ? 'Tải file bài đăng từ Metricool (CSV) rồi bấm "Nhập file Metricool".' : 'Người phụ trách marketing nhập file Metricool hằng tuần.'} />
      ) : (
        <div className="mem-card stack">
          <div className="section-title">{rows.length} bài · {vnDate(from)} – {vnDate(to)}</div>
          <div className="table-wrap"><table className="tbl keep" style={{ fontSize: 12.5 }}>
            <thead><tr><th>Ngày</th><th>Nền tảng · định dạng</th><th>Nội dung</th>{NUMS.map((m) => <th key={m.key} className="num">{m.label}</th>)}{canEdit && <th />}</tr></thead>
            <tbody>
              <tr style={{ fontWeight: 800 }}>
                <td>Tổng</td><td>{rows.length} bài</td><td />
                {NUMS.map((m) => <td key={m.key} className="num">{dash(total[m.key])}</td>)}{canEdit && <td />}
              </tr>
              {rows.map((p) => (
                <tr key={p.id ?? postKey(p)}>
                  <td style={{ whiteSpace: 'nowrap' }}>{vnDate(p.post_date)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{p.platform}{p.format ? ` · ${p.format}` : ''}</td>
                  <td style={{ maxWidth: 320, minWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={p.title}>
                    {p.url ? <a href={p.url} target="_blank" rel="noreferrer">{p.title || p.url}</a> : p.title || '—'}
                  </td>
                  {NUMS.map((m) => <td key={m.key} className="num">{dash(p[m.key])}</td>)}
                  {canEdit && <td><button className="mem-btn mem-btn-sm" onClick={() => void remove(p)} aria-label="Xóa bài">Xóa</button></td>}
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      )}

      {importing && <ImportPreview plan={importing} onClose={() => setImporting(null)} onSaved={(r) => {
        // Nhảy tới khoảng ngày của file để thấy ngay bài vừa nhập
        if (r.from && (r.from < from || r.to > to)) { setFrom(r.from); setTo(r.to) } else d.reload()
      }} />}
    </div>
  )
}

/* ================================================================= Nhập file */
interface ImportPlan {
  file: string
  notes: string[]               // nguồn từng file, cột dùng làm lượt xem, kiểu ngày
  rows: SocialPost[]            // đã gộp trùng trong file
  fresh: number; changed: number; same: number
  skipped: { reason: string; count: number; sample: string }[]
  from: string; to: string
}

function ImportPreview({ plan, onClose, onSaved }: { plan: ImportPlan; onClose: () => void; onSaved: (r: { from: string; to: string }) => void }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const todo = plan.fresh + plan.changed
  async function save() {
    setBusy(true)
    try {
      const r = await upsertPosts(plan.rows)
      toast(`Đã nhập: ${r.inserted} bài mới, ${r.updated} bài cập nhật số`)
      onSaved(plan); onClose()
    } catch (e) { toast(errText(e), true) } finally { setBusy(false) }
  }
  const skippedTotal = plan.same + plan.skipped.reduce((s, x) => s + x.count, 0)
  return (
    <Modal title={`Nhập bài đăng từ ${plan.file}`} onClose={onClose}>
      <div className="stack">
        <div>Đọc được <b>{plan.rows.length}</b> bài{plan.from ? <> ({vnDate(plan.from)} – {vnDate(plan.to)})</> : null}.</div>
        <div className="mem-caption">{plan.notes.map((n) => <div key={n}>· {n}</div>)}</div>
        <div className="table-wrap"><table className="tbl keep">
          <tbody>
            <tr><td>Bài mới</td><td className="num"><b>{plan.fresh}</b></td></tr>
            <tr><td>Cập nhật số (bài đã có)</td><td className="num"><b>{plan.changed}</b></td></tr>
            <tr><td>Bỏ qua</td><td className="num"><b>{skippedTotal}</b></td></tr>
          </tbody>
        </table></div>
        {skippedTotal > 0 && (
          <div className="mem-caption">
            {plan.same > 0 && <div>· {plan.same} bài đã có, số không đổi</div>}
            {plan.skipped.map((s) => <div key={s.reason}>· {s.count} dòng {s.reason}{s.sample ? ` (vd: ${s.sample})` : ''}</div>)}
          </div>
        )}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="mem-btn" onClick={onClose}>Hủy</button>
          <button className="mem-btn mem-btn-primary" disabled={busy || todo === 0} onClick={() => void save()}>{busy ? 'Đang lưu...' : todo ? `Lưu ${todo} bài` : 'Không có gì mới'}</button>
        </div>
      </div>
    </Modal>
  )
}

const ORDER_VI = { ymd: 'năm-tháng-ngày', dmy: 'ngày/tháng/năm', mdy: 'tháng/ngày/năm (kiểu Mỹ)', serial: 'ngày Excel' } as const

/** Đọc 1 file: CSV → Metricool; .xlsx → Content Planner nếu có cột NGÀY ĐĂNG, không thì Metricool. */
async function parseFile(f: File): Promise<{ rows: SocialPost[]; skipped: ImportPlan['skipped']; note: string }> {
  const lower = f.name.toLowerCase()
  if (lower.endsWith('.csv')) {
    const m = parseMetricool(parseCsv(await f.text()), f.name)
    return { rows: m.rows, skipped: m.skipped, note: metricoolNote(f.name, m) }
  }
  if (!lower.endsWith('.xlsx')) throw new Error(`${f.name}: chỉ nhận .csv hoặc .xlsx.`)
  const book = await openXlsx(f)
  for (const s of book.sheets) {
    const grid = await book.read(s.name)
    if (grid.slice(0, 15).some((r) => r.some((c) => norm(c?.v) === 'NGÀY ĐĂNG'))) {
      const p = await parsePlanner(f)
      return { rows: p.rows, skipped: p.skipped, note: `${f.name}: Content Planner, sheet "${p.sheet}"` }
    }
    const cells = grid.map((r) => r.map((c): Cell | undefined => (c ? { v: c.v, link: c.link ?? c.f?.match(/HYPERLINK\(\s*"([^"]+)"/i)?.[1] } : undefined)))
    if (looksLikeMetricool(cells)) {
      const m = parseMetricool(cells, f.name)
      return { rows: m.rows, skipped: m.skipped, note: metricoolNote(`${f.name} (sheet "${s.name}")`, m) }
    }
  }
  throw new Error(`${f.name}: không nhận ra định dạng (cần file bài đăng Metricool hoặc sheet "Hiệu quả Social").`)
}
function metricoolNote(name: string, m: ReturnType<typeof parseMetricool>) {
  const plats = [...new Set(m.rows.map((r) => r.platform))].join(', ') || '—'
  return `${name}: Metricool · ${plats} · lượt xem lấy từ cột "${m.viewsFrom ?? 'không có'}" · ngày đọc theo ${ORDER_VI[m.dateOrder]}`
}

async function planImport(files: File[]): Promise<ImportPlan> {
  const parsed: SocialPost[] = []; const skipped: ImportPlan['skipped'] = []; const notes: string[] = []
  for (const f of files) {
    const r = await parseFile(f)
    parsed.push(...r.rows); skipped.push(...r.skipped.map((s) => ({ ...s, reason: files.length > 1 ? `${s.reason} — ${f.name}` : s.reason }))); notes.push(r.note)
  }
  // Cùng một bài nhưng link khác dạng (www., m., ?query, / cuối) giữa Metricool và Content Planner → dùng lại link đã lưu
  const ds = parsed.map((r) => r.post_date).sort()
  if (ds.length) {
    const saved = new Map<string, string>()
    for (const p of await listPosts(addDays(ds[0], -3), addDays(ds[ds.length - 1], 3))) if (p.url) saved.set(`${p.platform}|${normUrl(p.url)}`, p.url)
    for (const r of parsed) if (r.url) r.url = saved.get(`${r.platform}|${normUrl(r.url)}`) ?? r.url
  }
  const uniq = new Map<string, SocialPost>()
  let dupCount = 0; let dupSample = ''
  for (const r of parsed) {
    const k = postKey(r); const old = uniq.get(k)
    if (!old) { uniq.set(k, r); continue }
    dupCount++; dupSample ||= r.url ?? r.title.slice(0, 40)
    for (const m of NUMS) { const a = old[m.key]; const b = r[m.key]; old[m.key] = a == null ? b : b == null ? a : Math.max(a, b) }
  }
  if (dupCount) skipped.push({ reason: 'trùng bài trong file (đã gộp, lấy số lớn nhất)', count: dupCount, sample: dupSample })
  const rows = [...uniq.values()]
  const existing = await findExistingPosts(rows)
  let fresh = 0; let changed = 0; let same = 0
  for (const r of rows) {
    const old = existing.get(postKey(r))
    if (!old) fresh++
    else if (mergePostNumbers(old, r)) changed++
    else same++
  }
  const dates = rows.map((r) => r.post_date).sort()
  return { file: files.length > 1 ? `${files.length} file` : files[0].name, notes, rows, fresh, changed, same, skipped, from: dates[0] ?? '', to: dates[dates.length - 1] ?? '' }
}

/* ---- Đọc sheet "Hiệu quả Social" của Content Planner (cần cả link/công thức HYPERLINK nên tự đọc file xlsx) ---- */
type XCell = { v: string | number | null; f?: string; link?: string }
const norm = (s: unknown) => String(s ?? '').normalize('NFC').trim().toUpperCase()

async function parsePlanner(f: File): Promise<{ sheet: string; rows: SocialPost[]; skipped: ImportPlan['skipped'] }> {
  const book = await openXlsx(f)
  const names = book.sheets.map((s) => s.name)
  const order = [...names.filter((n) => norm(n) === norm('Hiệu quả Social')), ...names.filter((n) => norm(n) !== norm('Hiệu quả Social'))]
  for (const name of order) {
    const grid = await book.read(name)
    const h = grid.slice(0, 15).findIndex((r) => r.some((c) => norm(c?.v) === 'NGÀY ĐĂNG'))
    if (h < 0) continue
    const head = grid[h].map((c) => norm(c?.v))
    const col = (...keys: string[]) => head.findIndex((x) => keys.some((k) => x.startsWith(k)))
    const ci = {
      date: col('NGÀY ĐĂNG'), chan: col('KÊNH'), url: col('URL'), title: col('NỘI DUNG'),
      views: col('XEM', 'VIEW'), likes: col('LIKE'), shares: col('SHARE'), saves: col('LƯU'), comments: col('BÌNH LUẬN', 'COMMENT'),
    }
    if (ci.chan < 0) throw new Error(`Sheet "${name}" thiếu cột KÊNH · ĐỊNH DẠNG.`)
    const rows: SocialPost[] = []
    const bad = new Map<string, { count: number; sample: string }>()
    const skip = (reason: string, sample: string) => { const b = bad.get(reason) ?? { count: 0, sample }; b.count++; bad.set(reason, b) }
    for (let i = h + 1; i < grid.length; i++) {
      const r = grid[i]; const at = (k: number) => (k >= 0 ? r[k] : undefined)
      const chan = String(at(ci.chan)?.v ?? '').trim()
      const title = String(at(ci.title)?.v ?? '').trim().replace(/^⭐\uFE0F?\s*/, '')
      const rawDate = at(ci.date)?.v ?? null
      if (!chan && !title && (rawDate == null || rawDate === '')) continue
      const date = toDate(rawDate)
      if (!date) { skip('thiếu hoặc sai ngày đăng', `dòng ${i + 1}`); continue }
      if (!chan) { skip('thiếu kênh', `dòng ${i + 1}`); continue }
      const [platform, ...fmt] = chan.split(' · ')
      const nums = { views: toNum(at(ci.views)), likes: toNum(at(ci.likes)), shares: toNum(at(ci.shares)), saves: toNum(at(ci.saves)), comments: toNum(at(ci.comments)) }
      rows.push({ post_date: date, platform: platform.trim(), format: fmt.join(' · ').trim(), url: toUrl(at(ci.url)), title, ...nums })
    }
    if (!rows.length && !bad.size) throw new Error(`Sheet "${name}" chưa có bài nào dưới dòng tiêu đề.`)
    return { sheet: name, rows, skipped: [...bad].map(([reason, b]) => ({ reason, ...b })) }
  }
  throw new Error('Không thấy sheet "Hiệu quả Social" (cần dòng tiêu đề có cột NGÀY ĐĂNG trong 15 dòng đầu).')
}

function toDate(v: string | number | null): string | null {
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000)
    return d.toISOString().slice(0, 10)
  }
  const s = String(v ?? '').trim()
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return null
}
function toNum(c: XCell | undefined): number | null {
  const v = c?.v
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null
  const s = String(v ?? '').trim()
  return /^\d[\d.,\s]*$/.test(s) ? Number(s.replace(/\D/g, '')) : null   // "chưa có", trống → null
}
function toUrl(c: XCell | undefined): string | null {
  const m = c?.f?.match(/HYPERLINK\(\s*"([^"]+)"/i)
  const s = (c?.link ?? m?.[1] ?? String(c?.v ?? '')).trim()
  return /^https?:\/\//i.test(s) ? s : null
}

/* ---- Đọc .xlsx tối giản: zip (DecompressionStream) + XML. Lấy giá trị, công thức và hyperlink của từng ô. ---- */
async function openXlsx(f: File) {
  const buf = new Uint8Array(await f.arrayBuffer())
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw new Error('File không phải .xlsx hợp lệ.')
  const entries = new Map<string, { method: number; size: number; off: number }>()
  let p = dv.getUint32(eocd + 16, true)
  const n = dv.getUint16(eocd + 10, true)
  const dec = new TextDecoder()
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break
    const nameLen = dv.getUint16(p + 28, true); const extra = dv.getUint16(p + 30, true); const comment = dv.getUint16(p + 32, true)
    entries.set(dec.decode(buf.subarray(p + 46, p + 46 + nameLen)), { method: dv.getUint16(p + 10, true), size: dv.getUint32(p + 20, true), off: dv.getUint32(p + 42, true) })
    p += 46 + nameLen + extra + comment
  }
  async function text(path: string): Promise<string | null> {
    const e = entries.get(path.replace(/^\//, ''))
    if (!e) return null
    const start = e.off + 30 + dv.getUint16(e.off + 26, true) + dv.getUint16(e.off + 28, true)
    const raw = buf.slice(start, start + e.size)
    if (e.method === 0) return dec.decode(raw)
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
    return new Response(stream).text()
  }
  const xml = async (path: string) => { const t = await text(path); return t == null ? null : new DOMParser().parseFromString(t, 'application/xml') }
  const tags = (d: Document | Element, tag: string) => Array.from(d.getElementsByTagNameNS('*', tag))
  const rid = (el: Element) => el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? el.getAttribute('r:id') ?? ''
  const rels = async (path: string) => {
    const d = await xml(path)
    return new Map((d ? tags(d, 'Relationship') : []).map((r) => [r.getAttribute('Id') ?? '', r.getAttribute('Target') ?? '']))
  }
  const wb = await xml('xl/workbook.xml')
  if (!wb) throw new Error('File không phải .xlsx hợp lệ.')
  const wbRels = await rels('xl/_rels/workbook.xml.rels')
  const sheets = tags(wb, 'sheet').map((s) => {
    const t = wbRels.get(rid(s)) ?? ''
    return { name: s.getAttribute('name') ?? '', path: t.startsWith('/') ? t.slice(1) : `xl/${t}` }
  })
  const ssDoc = await xml('xl/sharedStrings.xml')
  const shared = ssDoc ? tags(ssDoc, 'si').map((si) => tags(si, 't').filter((t) => !t.closest('rPh')).map((t) => t.textContent ?? '').join('')) : []
  const colIdx = (ref: string) => { let c = 0; for (const ch of ref.replace(/\d+$/, '')) c = c * 26 + ch.charCodeAt(0) - 64; return c - 1 }

  async function read(name: string): Promise<(XCell | undefined)[][]> {
    const s = sheets.find((x) => x.name === name)
    const d = s && await xml(s.path)
    if (!s || !d) return []
    const grid: (XCell | undefined)[][] = []
    for (const row of tags(d, 'row')) {
      const ri = Number(row.getAttribute('r')) - 1
      const out: (XCell | undefined)[] = (grid[ri] = [])
      tags(row, 'c').forEach((c, k) => {
        const ref = c.getAttribute('r'); const ci = ref ? colIdx(ref) : k
        const t = c.getAttribute('t'); const vEl = tags(c, 'v')[0]; const fEl = tags(c, 'f')[0]
        let v: string | number | null = vEl?.textContent ?? null
        if (t === 's') v = shared[Number(v)] ?? ''
        else if (t === 'inlineStr') v = tags(c, 't').map((x) => x.textContent ?? '').join('')
        else if (t !== 'str' && t !== 'e' && t !== 'b' && v != null && v !== '' && !Number.isNaN(Number(v))) v = Number(v)
        out[ci] = { v, f: fEl?.textContent ?? undefined }
      })
    }
    const links = tags(d, 'hyperlink')
    if (links.length) {
      const dir = s.path.slice(0, s.path.lastIndexOf('/'))
      const sr = await rels(`${dir}/_rels/${s.path.slice(dir.length + 1)}.rels`)
      for (const h of links) {
        const target = sr.get(rid(h)); const ref = (h.getAttribute('ref') ?? '').split(':')[0]
        if (!target || !ref) continue
        const ri = Number(ref.replace(/^[A-Z]+/, '')) - 1; const ci = colIdx(ref)
        const row = (grid[ri] ??= [])
        row[ci] = { ...(row[ci] ?? { v: null }), link: target }
      }
    }
    for (let i = 0; i < grid.length; i++) grid[i] ??= []
    return grid
  }
  return { sheets, read }
}
