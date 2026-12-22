import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../../../core/auth'
import { addDays, num, pct, short, today, vnDate } from '../../../core/format'
import { Empty, ErrorBox, Loading, Modal, PageHead, errText, useAsync, useToast } from '../../../core/ui'
import { C_CUR, C_PREV, GroupBars, Legend, type BarGroup } from '../daily/charts'
import D5Check from '../daily/D5Check'
import { ddmm, signedPct, signedShort, toneColor, weekdayShort } from '../daily/Launches'
import { itemCatalog, matchLaunch } from '../daily/launchMatch'
import type { ItemDay, Launch } from '../daily/types'
import { deleteCampaign, loadPlans, loadSales, saveCampaign } from './api'
import { buildDeal, buildLaunch, latestOf, lift, type Campaign, type CampaignDay, type Point, type Sum } from './calc'

const CHANNELS: [string, string][] = [['shopeefood', 'ShopeeFood'], ['grab', 'Grab'], ['be', 'Be'], ['xanh_sm', 'Xanh SM'], ['tai_cho', 'Tại chỗ'], ['mang_ve', 'Mang về']]
const chName = (k: string) => CHANNELS.find(([x]) => x === k)?.[1] ?? k
const REFRESH_MS = 5 * 60_000
const r1 = (v: number) => Math.round(v * 1000) / 1000
const pctOr = (v: number | null) => (v == null ? '—' : signedPct(r1(v)))
const rate = (a: number, b: number) => (b > 0 ? a / b : null)
const rateText = (v: number | null) => (v == null ? '—' : pct(r1(v)))

type Metric = 'net' | 'orders' | 'discount' | 'qty'
const valueOf = (m: Metric, s: Sum | null) => (!s ? null : m === 'discount' ? rate(s.discount, s.gross) : m === 'net' ? s.net : s.orders)
const fmtOf = (m: Metric) => (m === 'net' ? short : m === 'discount' ? (n: number) => pct(r1(n)) : (n: number) => num(n))

/** Marketing · Deal & món mới: số tự đọc lại từ iPOS mỗi 5 phút và khi quay lại trang. */
export default function Campaigns() {
  const { branches, can } = useAuth()
  const toast = useToast()
  const canEdit = can('mkt.edit')
  const [branch, setBranch] = useState('')
  const [editing, setEditing] = useState<Campaign | 'new' | null>(null)
  const plans = useAsync(loadPlans, [])
  const from = useMemo(() => {
    if (!plans.data) return null
    const starts = [...plans.data.campaigns.map((c) => c.start_date), ...plans.data.launches.flatMap((l) => (l.is_active && l.launch_date ? [l.launch_date] : []))]
    // 7 ngày trước sự kiện + 8 tuần tìm mốc cùng thứ
    return addDays(starts.sort()[0] ?? today(), -63)
  }, [plans.data])
  const sales = useAsync(async () => (from ? loadSales(from, today()) : null), [from])
  const reload = sales.reload
  useEffect(() => {
    const run = () => { if (!document.hidden) reload() }
    const t = window.setInterval(run, REFRESH_MS)
    document.addEventListener('visibilitychange', run)
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', run) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const raw = sales.data
  const upTo = raw ? latestOf(raw.channels) : null
  const itemsTo = raw ? latestOf(raw.items) : null
  const shops = useMemo(() => {
    if (!raw || !upTo) return []
    const live = new Set(raw.channels.filter((r) => r.sale_date >= addDays(upTo, -6)).map((r) => r.branch_id))
    return branches.filter((b) => live.has(b.id))
  }, [raw, upTo, branches])
  const data = useMemo(() => {
    if (!raw || !branch) return raw
    const f = (r: { branch_id: string }) => r.branch_id === branch
    return { channels: raw.channels.filter(f), items: raw.items.filter(f) }
  }, [raw, branch])
  // Món mới chưa gắn mã: khớp theo tên với món mới xuất hiện trên D5
  const launches = useMemo(() => {
    if (!plans.data || !raw || !from) return []
    const cat = itemCatalog(raw.items)
    return plans.data.launches.filter((l) => l.is_active).map((l) => {
      const m = l.item_codes.length ? null : matchLaunch(l, cat, from)
      return m ? { ...l, item_codes: m.codes, launch_date: l.launch_date ?? m.firstSeen } : l
    }).filter((l) => l.launch_date && upTo && l.launch_date <= upTo)
  }, [plans.data, raw, from, upTo])

  async function remove(c: Campaign) {
    if (!window.confirm(`Xóa “${c.name}”? Doanh thu vẫn giữ nguyên, chỉ bỏ phần theo dõi.`)) return
    try { await deleteCampaign(c.id); toast('Đã xóa'); plans.reload() } catch (e) { toast(errText(e), true) }
  }

  const error = plans.error ?? sales.error
  const hasTable = plans.data?.hasTable
  return (
    <div className="stack dense">
      <PageHead title="Deal & món mới" sub={`So với TB 4 tuần cùng thứ trước khi bắt đầu, không tính B2B.${upTo ? ` Số kênh đến ${ddmm(upTo)}, số món đến ${itemsTo ? ddmm(itemsTo) : '—'}. Tự cập nhật khi iPOS có số mới.` : ''}`} />
      <D5Check />
      <div className="spread">
        <div className="chip-row rp-chips">
          {shops.length > 1 && [{ id: '', name: 'Tất cả' }, ...shops].map((b) => (
            <button key={b.id} className={`chip ${branch === b.id ? 'on' : ''}`} aria-pressed={branch === b.id} onClick={() => setBranch(b.id)}>{b.name.replace(/^.*CN\s+/, '')}</button>
          ))}
        </div>
        {canEdit && hasTable && <button className="mem-btn mem-btn-sm mem-btn-primary" onClick={() => setEditing('new')}>+ Thêm deal</button>}
      </div>
      {canEdit && hasTable === false && <div className="alert">Để thêm hoặc sửa deal, hãy chạy file <b>0053_marketing_campaigns.sql</b> trong Supabase → SQL Editor. Số liệu bên dưới vẫn là số thật.</div>}
      {error && !data ? <ErrorBox error={error} retry={() => { plans.reload(); reload() }} /> : !data || !plans.data ? <Loading /> : (
        <>
          {error ? <div className="alert bad" role="alert">Chưa cập nhật được số mới, đang hiện số lần tải trước · {errText(error)}</div> : null}
          {!plans.data.campaigns.length && !launches.length && <Empty title="Chưa có deal hay món mới nào" />}
          {plans.data.campaigns.map((c) => (
            <DealCard key={c.id} c={c} rows={data.channels} items={data.items} itemsTo={itemsTo}
              actions={canEdit && hasTable ? <><button className="mem-btn mem-btn-sm" onClick={() => setEditing(c)}>Sửa</button><button className="mem-btn mem-btn-sm" onClick={() => void remove(c)}>Xóa</button></> : null} />
          ))}
          {launches.map((l) => <LaunchCard key={l.id} l={l} rows={data.channels} items={data.items} itemsTo={itemsTo} campaigns={plans.data!.campaigns} />)}
        </>
      )}
      {editing && <DealForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={plans.reload} />}
    </div>
  )
}

function Tabs({ value, onChange, options }: { value: Metric; onChange: (m: Metric) => void; options: [Metric, string][] }) {
  return (
    <div className="seg rp-seg-sm" role="tablist" aria-label="Chỉ số">
      {options.map(([k, l]) => <button key={k} role="tab" aria-selected={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>)}
    </div>
  )
}

function Chart({ points, metric, label }: { points: Point[]; metric: Metric; label: string }) {
  const fmt = fmtOf(metric)
  const groups: BarGroup[] = points.map((p) => {
    const v = metric === 'qty' ? p.qty : valueOf(metric, p.now)
    const b = metric === 'qty' ? null : valueOf(metric, p.base)
    return {
      key: p.date, label: weekdayShort(p.date), sub: ddmm(p.date), showTop: p.active,
      bars: [{ v, color: p.active ? C_CUR : C_PREV }], tick: b, top: v == null ? undefined : fmt(v),
      info: <><b>{weekdayShort(p.date)} {ddmm(p.date)}</b>: {v == null ? <span className="m">chưa có số</span> : fmt(v)}
        {b != null && <span className="m"> · TB cùng thứ {fmt(b)}{v != null && metric !== 'discount' ? ` (${pctOr(lift(v, b))})` : ''}</span>}</>,
    }
  })
  return <GroupBars groups={groups} height={230} fmt={fmt} ariaLabel={label} emptyInfo={<span className="m">Chạm vào cột để xem chi tiết</span>} />
}

function Kpi({ label, value, delta, sub }: { label: string; value: string; delta?: number | null; sub: string }) {
  return <div><div className="rp-lbl">{label}</div><div className="mem-kpi">{value}</div>
    <div className="rp-d">{delta != null && <b style={{ color: toneColor(delta) }}>{signedPct(r1(delta))} </b>}<span className="m">{sub}</span></div></div>
}

function DealCard({ c, rows, items, itemsTo, actions }: { c: Campaign; rows: CampaignDay[]; items: ItemDay[]; itemsTo: string | null; actions: React.ReactNode }) {
  const [metric, setMetric] = useState<Metric>('net')
  const d = useMemo(() => buildDeal(rows, items, c), [rows, items, c])
  const { now, base, days } = d.total
  const ch = chName(c.channel)
  const keep = rate(now.net, now.gross), keepBase = rate(base.net, base.gross)
  return (
    <div className="mem-card stack" style={{ gap: 8 }}>
      <div className="spread">
        <div>
          <div className="section-title">{c.name}</div>
          <div className="mem-caption">{ch} · {weekdayShort(c.start_date)} {ddmm(c.start_date)} đến {weekdayShort(c.end_date)} {ddmm(c.end_date)} · đã có số {days}/{d.daysAll} ngày{c.note ? ` · ${c.note}` : ''}</div>
        </div>
        <div className="row" style={{ gap: 4 }}>{actions}</div>
      </div>
      {!days ? <div className="mem-caption">Chưa có số bán trong thời gian chạy deal.</div> : (
        <div className="kpi-strip">
          <Kpi label={`Doanh thu ${ch}`} value={short(now.net)} delta={lift(now.net, base.net)} sub={`${signedShort(now.net - base.net)} so TB cùng thứ`} />
          <Kpi label={`Đơn ${ch}`} value={num(now.orders)} delta={lift(now.orders, base.orders)} sub={`TB cùng thứ ${num(base.orders)}`} />
          <Kpi label="Thực nhận / giá gốc" value={rateText(keep)} sub={`thường ${rateText(keepBase)} · giảm giá ${rateText(rate(now.discount, now.gross))} (thường ${rateText(rate(base.discount, base.gross))})`} />
          <Kpi label="Doanh thu các kênh khác" value={short(d.others.now.net)} delta={lift(d.others.now.net, d.others.base.net)} sub="so TB cùng thứ" />
        </div>
      )}
      <div className="rp-ch-head">
        <Tabs value={metric} onChange={setMetric} options={[['net', 'Doanh thu'], ['orders', 'Đơn'], ['discount', '% giảm giá'], ['qty', 'Phần món deal']]} />
        <Legend items={[{ label: 'Ngày chạy deal', color: C_CUR }, { label: '7 ngày trước', color: C_PREV }, ...(metric === 'qty' ? [] : [{ label: 'TB cùng thứ', color: C_CUR, kind: 'tick' as const }])]} />
      </div>
      {metric === 'qty' && <ItemNote itemsTo={itemsTo} since={c.start_date} hasCode={c.item_codes.length > 0} />}
      <Chart points={d.points} metric={metric} label={`${ch} theo ngày`} />
      <div className="table-wrap"><table className="tbl keep">
        <thead><tr><th>Ngày</th><th className="num">Doanh thu</th><th className="num">so cùng thứ</th><th className="num">Đơn</th><th className="num">so cùng thứ</th><th className="num">Giảm giá</th><th className="num">Hoa hồng</th><th className="num">Thực nhận</th></tr></thead>
        <tbody>{d.points.filter((p) => p.active).map((p) => (
          <tr key={p.date}><td style={{ whiteSpace: 'nowrap' }}><b>{weekdayShort(p.date)}</b> {ddmm(p.date)}</td>
            {!p.now ? <td colSpan={7} className="mem-caption">chưa có số</td> : <>
              <td className="num"><b>{short(p.now.net)}</b></td><Delta v={p.base && lift(p.now.net, p.base.net)} />
              <td className="num">{num(p.now.orders)}</td><Delta v={p.base && lift(p.now.orders, p.base.orders)} />
              <td className="num">{short(p.now.discount)} ({rateText(rate(p.now.discount, p.now.gross))})</td>
              <td className="num">{short(p.now.commission)}</td><td className="num">{rateText(rate(p.now.net, p.now.gross))}</td></>}
          </tr>
        ))}</tbody>
      </table></div>
    </div>
  )
}

const Delta = ({ v }: { v: number | null }) => <td className="num" style={{ color: toneColor(v), fontWeight: 700 }}>{pctOr(v)}</td>

function ItemNote({ itemsTo, since, hasCode }: { itemsTo: string | null; since: string; hasCode: boolean }) {
  if (itemsTo && itemsTo >= since && hasCode) return null
  return <div className="alert" style={{ padding: '6px 10px' }}>{!itemsTo || itemsTo < since
    ? `Số theo món mới có đến ${itemsTo ? ddmm(itemsTo) : '—'}, chưa có số từ ${ddmm(since)}. Biểu đồ tự hiện khi báo cáo món iPOS được đổ về.`
    : 'Chưa thấy món khớp tên trên iPOS.'}</div>
}

const VERDICT = {
  early: ['Chưa đủ 7 ngày', 'mem-tag-neutral'], up: ['Có dấu hiệu kéo khách', 'mem-tag-success'],
  flat: ['Chưa thấy kéo thêm khách', 'mem-tag-warning'], down: ['Khách giảm', 'mem-tag-danger'],
} as const

function LaunchCard({ l, rows, items, itemsTo, campaigns }: { l: Launch; rows: CampaignDay[]; items: ItemDay[]; itemsTo: string | null; campaigns: Campaign[] }) {
  const [metric, setMetric] = useState<Metric>('orders')
  const start = l.launch_date!
  // Deal chạm vào khoảng 7 ngày trước → 14 ngày sau ra mắt thì tách kênh đó ra
  const dealKeys = useMemo(() => [...new Set(campaigns.filter((c) => c.start_date <= addDays(start, 13) && c.end_date >= addDays(start, -7)).map((c) => c.channel))], [campaigns, start])
  const r = useMemo(() => buildLaunch(rows, items, l, dealKeys), [rows, items, l, dealKeys])
  const [label, cls] = VERDICT[r.verdict]
  const main = r.rows[0]
  const pts = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v * 100))} điểm %`)
  const lo = (t: typeof main.after, f: 'orders' | 'net') => lift(t.now[f], t.base[f])
  return (
    <div className="mem-card stack" style={{ gap: 8 }}>
      <div>
        <div className="row" style={{ gap: 8 }}><div className="section-title">Món mới: {l.name}</div><span className={`mem-tag ${cls}`}>{label}</span></div>
        <div className="mem-caption">Mở bán {weekdayShort(start)} {ddmm(start)} · đã có số {main.after.days} ngày{dealKeys.length ? ` · tách riêng ${dealKeys.map(chName).join(', ')} vì đang có deal cùng lúc` : ''}</div>
      </div>
      {main.after.days > 0 && (
        <div className="kpi-strip">
          <Kpi label="Đơn sau ra mắt" value={num(main.after.now.orders)} delta={lo(main.after, 'orders')} sub="so TB cùng thứ" />
          <Kpi label="Doanh thu sau ra mắt" value={short(main.after.now.net)} delta={lo(main.after, 'net')} sub="so TB cùng thứ" />
          <Kpi label="Đơn: sau so với trước ra mắt" value={pts(r.diffOrders)} sub={`7 ngày trước đã ${pctOr(lo(main.before, 'orders'))} so TB cùng thứ`} />
          <Kpi label={`Bán ${l.name}`} value={r.itemQty == null ? '—' : `${num(r.itemQty)} phần`} sub={r.itemQty == null ? 'chưa có số món' : `${short(r.itemRevenue ?? 0)} trong ${r.itemDays} ngày`} />
        </div>
      )}
      <div className="rp-ch-head">
        <Tabs value={metric} onChange={setMetric} options={[['orders', 'Đơn (lượng khách)'], ['net', 'Doanh thu'], ['qty', 'Phần món mới']]} />
        <Legend items={[{ label: 'Từ ngày ra mắt', color: C_CUR }, { label: '7 ngày trước', color: C_PREV }, ...(metric === 'qty' ? [] : [{ label: 'TB cùng thứ', color: C_CUR, kind: 'tick' as const }])]} />
      </div>
      {metric === 'qty' ? <ItemNote itemsTo={itemsTo} since={start} hasCode={l.item_codes.length > 0} /> : dealKeys.length > 0 && <div className="mem-caption">Biểu đồ chỉ gồm các kênh không chạy deal.</div>}
      <Chart points={r.points} metric={metric} label={`${l.name}: trước và sau ra mắt`} />
      <div className="table-wrap"><table className="tbl keep">
        <thead><tr><th>Kênh (so TB cùng thứ)</th><th className="num">Đơn: 7 ngày trước</th><th className="num">Đơn: sau ra mắt</th><th className="num">DT: 7 ngày trước</th><th className="num">DT: sau ra mắt</th></tr></thead>
        <tbody>{r.rows.map((x, i) => (
          <tr key={x.key}><td>{i === 0 ? <b>{x.label}</b> : x.label}</td><Delta v={lo(x.before, 'orders')} /><Delta v={lo(x.after, 'orders')} /><Delta v={lo(x.before, 'net')} /><Delta v={lo(x.after, 'net')} /></tr>
        ))}</tbody>
      </table></div>
      <div className="mem-caption">Đánh giá khi đủ 7 ngày: đơn tăng thêm từ 10 điểm % so với trước ra mắt là có dấu hiệu kéo khách. Đây là so sánh trước/sau, dịp lễ và thời tiết vẫn có thể ảnh hưởng.</div>
    </div>
  )
}

function DealForm({ initial, onClose, onSaved }: { initial: Campaign | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [f, setF] = useState({ name: initial?.name ?? '', channel: initial?.channel ?? 'shopeefood', start: initial?.start_date ?? today(), end: initial?.end_date ?? addDays(today(), 6), codes: initial?.item_codes.join(', ') ?? '', note: initial?.note ?? '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!f.name.trim()) return setErr('Hãy nhập tên deal.')
    if (!f.start || !f.end || f.end < f.start) return setErr(`Ngày hết hạn phải từ ${f.start ? vnDate(f.start) : 'ngày bắt đầu'} trở đi.`)
    setBusy(true); setErr('')
    try {
      await saveCampaign({ id: initial?.id, name: f.name.trim(), channel: f.channel, start_date: f.start, end_date: f.end, item_codes: f.codes.split(/[,\s]+/).map((x) => x.toUpperCase()).filter(Boolean), note: f.note.trim() })
      toast('Đã lưu deal'); onSaved(); onClose()
    } catch (e2) { setErr(errText(e2)) } finally { setBusy(false) }
  }
  return (
    <Modal title={initial ? 'Sửa deal' : 'Thêm deal'} onClose={onClose}>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <div className="field"><label htmlFor="dl-name">Tên deal</label><input id="dl-name" className="input" value={f.name} onChange={set('name')} /></div>
        <div className="form-grid">
          <div className="field"><label htmlFor="dl-ch">Kênh</label><select id="dl-ch" className="input" value={f.channel} onChange={set('channel')}>{CHANNELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div className="field"><label htmlFor="dl-codes">Mã món iPOS</label><input id="dl-codes" className="input" placeholder="Ví dụ: XO13" value={f.codes} onChange={set('codes')} /></div>
          <div className="field"><label htmlFor="dl-from">Bắt đầu</label><input id="dl-from" type="date" className="input" value={f.start} onChange={set('start')} /></div>
          <div className="field"><label htmlFor="dl-to">Ngày cuối dùng voucher</label><input id="dl-to" type="date" className="input" value={f.end} onChange={set('end')} /></div>
        </div>
        <div className="field"><label htmlFor="dl-note">Ghi chú</label><textarea id="dl-note" className="input" value={f.note} onChange={set('note')} /></div>
        {err && <div className="alert bad" role="alert">{err}</div>}
        <div className="row" style={{ justifyContent: 'flex-end' }}><button type="button" className="mem-btn" onClick={onClose}>Hủy</button><button className="mem-btn mem-btn-primary" disabled={busy}>{busy ? 'Đang lưu...' : 'Lưu'}</button></div>
      </form>
    </Modal>
  )
}
