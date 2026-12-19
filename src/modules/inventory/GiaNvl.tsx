import { useMemo, useState } from 'react'
import { exportXlsx } from '../../core/excel'
import { num, pct, vnDate } from '../../core/format'
import { IconDownload } from '../../core/icons'
import { Empty, ErrorBox, Loading, PageHead, useAsync } from '../../core/ui'
import { DAY, dt, lastSync, loadCosts, loadItemClasses, loadPurchases, loadRecipes, prevMonthOf } from './invData'
import { ALERT_PCT, ITEM_GROUPS, WAREHOUSES, batchesOf, costTable, dailyPrices, dishImpacts, impactOf, itemGroup, priceChanges, subgroupOf, subgroupOrder, vnDay, type CostLine, type DailyRow, type ItemGroup, type PriceChange } from './invLogic'
import { RecipeTable, makeCostLookup } from './RecipeView'

async function load() {
  const { run, month } = await lastSync()
  const months = month ? [month, prevMonthOf(month)] : []
  if (!run) return null
  const [costs, lines, recipes, classes] = await Promise.all([
    loadCosts(months), loadPurchases(new Date(Date.now() - 400 * DAY).toISOString()), loadRecipes(), loadItemClasses(month),
  ])
  return { run, month, prev: months[1] ?? null, costs, lines, recipes, classes }
}

const th = { textAlign: 'center' as const }
const price = (v: number | null | undefined) => (v == null || !v ? '—' : v >= 100 ? num(v) : v.toLocaleString('vi-VN', { maximumFractionDigits: 2 }))
const tone = (p: number | null) => (p == null ? undefined : p >= ALERT_PCT ? 'var(--danger, #c62828)' : p <= -ALERT_PCT ? 'var(--ok, #2e7d32)' : undefined)
const pctCell = (p: number | null) => (
  <td className="num" style={{ color: tone(p), fontWeight: p != null && Math.abs(p) >= ALERT_PCT ? 800 : undefined }}>{p == null ? '—' : Math.abs(p) < 0.0005 ? '0%' : (p > 0 ? '+' : '') + pct(p)}</td>
)

/**
 * Giá nguyên vật liệu: giá nhập theo từng đợt (phiếu nhập Inventory) và giá vốn tháng của NVL, bán thành phẩm.
 * Bấm một dòng: các đợt nhập gần nhất và món bị ảnh hưởng (mức đổi cost/phần là DỰ BÁO).
 */
export default function GiaNvl() {
  const d = useAsync(load, [])
  const [kind, setKind] = useState<ItemGroup | 'btp'>('nvl')
  const [onlyUp, setOnlyUp] = useState(false)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [view, setView] = useState<'ngay' | 'von'>('ngay')
  const [ymSel, setYm] = useState<string | null>(null)
  const [onlyBought, setOnlyBought] = useState(false)
  const [showOld, setShowOld] = useState(false)
  const [openSubs, setOpenSubs] = useState<Set<string>>(new Set())
  const toggleSub = (sg: string) => setOpenSubs((o) => { const n = new Set(o); if (n.has(sg)) n.delete(sg); else n.add(sg); return n })

  const data = d.data
  const month = data?.month ?? ''
  const cost = useMemo(() => (data ? costTable(data.costs, month, data.prev) : []), [data, month])
  const changes = useMemo(() => new Map((data ? priceChanges(data.lines, true) : []).map((c) => [c.item_id, c])), [data])
  const active = useMemo(() => (data?.recipes ?? []).filter((r) => r.active), [data])
  const lookup = useMemo(() => makeCostLookup(data?.costs ?? [], month), [data, month])
  // mỗi mặt hàng mua vào (không phải món, không phải BTP) xếp vào một nhóm theo loại hàng Inventory;
  // hàng có phiếu nhập nhưng chưa có giá vốn (công cụ, hoá phẩm…) vẫn hiện để xem giá nhập
  // hàng không nhập trong 6 tháng gần nhất thì ẩn (bán thành phẩm tự chế biến nên không xét)
  const cutoff = useMemo(() => new Date(Date.now() - 183 * DAY).toISOString(), [])
  const lastBuy = useMemo(() => { const m = new Map<string, string>(); for (const l of data?.lines ?? []) if ((m.get(l.item_id) ?? '') < l.gr_date) m.set(l.item_id, l.gr_date); return m }, [data])
  const stale = (id: string) => (lastBuy.get(id) ?? '') < cutoff
  const allItems = useMemo(() => {
    const out: (CostLine & { group: ItemGroup | 'btp'; cls: string | null })[] = []
    const seen = new Set<string>()
    for (const c of cost) {
      if (c.kind === 'mon') continue
      const cls = data?.classes?.get(c.item_id) ?? changes.get(c.item_id)?.cls ?? null
      out.push({ ...c, group: c.kind === 'btp' ? 'btp' : itemGroup(cls, c.item_id), cls })
      seen.add(c.item_id)
    }
    for (const ch of changes.values()) {
      if (seen.has(ch.item_id)) continue
      out.push({ item_id: ch.item_id, item_name: ch.item_name, unit: ch.unit, kind: 'nvl', byWh: {}, prevByWh: {}, avg: null, prevAvg: null, pct: null, group: itemGroup(ch.cls, ch.item_id), cls: ch.cls })
    }
    return out
  }, [cost, changes, data])
  const hidden = useMemo(() => allItems.filter((i) => i.group !== 'btp' && stale(i.item_id)), [allItems, lastBuy, cutoff])
  const items = useMemo(() => (showOld ? allItems : allItems.filter((i) => i.group === 'btp' || !stale(i.item_id))), [allItems, showOld, lastBuy, cutoff])
  const counts = useMemo(() => { const m = new Map<string, number>(); for (const i of items) m.set(i.group, (m.get(i.group) ?? 0) + 1); return m }, [items])
  // bán thành phẩm do bếp tự chế biến, không có phiếu nhập: bỏ các cột giá nhập và nhà cung cấp
  const buys = kind !== 'btp'
  const match = (s: string) => !q || s.toLowerCase().includes(q.trim().toLowerCase())
  const recent = (iso: string) => Date.now() - +new Date(iso) < 60 * DAY

  const rows = items
    .filter((c) => c.group === kind && match(c.item_name + ' ' + c.item_id))
    .map((c) => ({ c, ch: changes.get(c.item_id) ?? null }))
    .filter(({ ch }) => !onlyUp || !buys || (ch?.pct != null && ch.pct >= ALERT_PCT && recent(ch.last.date)))
    .sort((a, b) => onlyUp ? (b.ch?.pct ?? 0) - (a.ch?.pct ?? 0) : (b.ch?.last.date ?? '').localeCompare(a.ch?.last.date ?? '') || a.c.item_name.localeCompare(b.c.item_name, 'vi'))
  const gv = (c: CostLine) => c.byWh.KBTT ?? c.avg
  const gvPrev = (c: CostLine) => c.prevByWh.KBTT ?? c.prevAvg
  // tăng/giảm giá vốn tính đúng trên hai số đang hiện (tháng trước → tháng này)
  const gvPct = (c: CostLine) => { const a = gvPrev(c), b = gv(c); return a && b ? b / a - 1 : null }
  // nhóm hàng hoá chi tiết (gia vị, rau củ, thịt trứng…; ly, hộp, túi…) để chia bảng thành từng khúc
  const subRank = (name: string) => { const sg = subgroupOf(kind, name); return sg ? subgroupOrder(kind).indexOf(sg) : 0 }
  if (!onlyUp) rows.sort((a, b) => subRank(a.c.item_name) - subRank(b.c.item_name) || a.c.item_name.localeCompare(b.c.item_name, 'vi'))

  // bảng giá nhập theo ngày: đủ các ngày của tháng, ngày nào nhập thì ghi giá và mức tăng/giảm so lần nhập trước
  const months = useMemo(() => [...new Set((data?.lines ?? []).map((l) => vnDay(l.gr_date).slice(0, 7)))].sort(), [data])
  const ym = ymSel ?? (months.includes(month.slice(0, 7)) ? month.slice(0, 7) : months[months.length - 1] ?? '')
  const itemById = useMemo(() => new Map(items.map((i) => [i.item_id, i])), [items])
  const daily = useMemo(() => new Map((data && ym ? dailyPrices(data.lines, ym, true) : []).map((r) => [r.item_id, r])), [data, ym])
  const byDay = view === 'ngay'
  // mọi mặt hàng của nhóm đều hiện; hàng không nhập trong tháng để trống các ngày, đầu tháng là giá lần nhập gần nhất
  const dayRows: DailyRow[] = items
    .filter((c) => c.group === kind && match(c.item_name + ' ' + c.item_id))
    .map((c) => daily.get(c.item_id) ?? { item_id: c.item_id, item_name: c.item_name, unit: c.unit, base: null, days: new Map(), last: null, pct: null })
    .filter((r) => !onlyBought || r.days.size > 0)
    .filter((r) => !onlyUp || (r.pct != null && r.pct >= ALERT_PCT))
    .sort((a, b) => (onlyUp ? (b.pct ?? 0) - (a.pct ?? 0) : 0) || subRank(a.item_name) - subRank(b.item_name) || a.item_name.localeCompare(b.item_name, 'vi'))
  const boughtCount = dayRows.filter((r) => r.days.size > 0).length
  const nDays = ym ? new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate() : 0
  const dayList = Array.from({ length: nDays }, (_, i) => i + 1)
  const todayYm = new Date().toISOString().slice(0, 7)
  const todayD = new Date().getDate()
  const wd = (d: number) => { const w = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, d).getDay(); return w === 0 ? 'CN' : 'T' + (w + 1) }
  const monthIdx = months.indexOf(ym)
  const shownCounts = counts
  // ba cột đầu (STT, mã hàng, tên) đứng yên khi kéo ngang trên máy tính; điện thoại thì cuộn cả bảng
  const wide = typeof window !== 'undefined' && window.innerWidth >= 760
  const stick = (left: number, w?: number) => (wide ? { position: 'sticky' as const, left, background: '#fff', zIndex: 1, ...(w ? { width: w, minWidth: w, maxWidth: w } : {}) } : {})
  const ellip = { whiteSpace: 'nowrap' as const, overflow: 'hidden', textOverflow: 'ellipsis' }
  const signed = (p: number) => (Math.abs(p) < 0.0005 ? '0%' : (p > 0 ? '+' : '') + pct(p))
  const kindName = kind === 'btp' ? 'Bán thành phẩm' : ITEM_GROUPS.find((g) => g.id === kind)!.name
  const ml = month ? `T${Number(month.slice(5, 7))}` : ''
  const pl = data?.prev ? `T${Number(data.prev.slice(5, 7))}` : ''


  type Item = (typeof items)[number]
  function detailRow(c: Item, ch: PriceChange | null, cols: number) {
    const bs = batchesOf(data!.lines, c.item_id).slice(0, 8)
    const moved = !!ch?.prev && Math.abs(ch.last.price - ch.prev.price) > 1e-9
    const imps = moved ? dishImpacts(impactOf(c.item_id, ch!.unit, ch!.last.price - ch!.prev!.price, active), active).filter((i) => i.delta != null).sort((a, b) => Math.abs(b.delta!) - Math.abs(a.delta!)) : []
    return (
      <tr key={c.item_id + '-x'} className="sub">
        <td colSpan={cols}>
                            <div className="stack" style={{ gap: 8, position: 'sticky', left: 12, maxWidth: 'min(900px, calc(100vw - 80px))' }}>
                              {kind === 'btp' && (() => {
                                const rc = active.find((r) => r.item_id === c.item_id)
                                return (
                                  <>
                                    <div>Giá vốn theo kho: {WAREHOUSES.filter((w) => c.byWh[w.id]).map((w) => `${w.name} ${price(c.byWh[w.id])}`).join(' · ') || '—'}</div>
                                    {rc ? <RecipeTable recipe={rc} recipes={active} cost={lookup} wh="KBTT" /> : <div>Chưa có công thức trên Inventory cho bán thành phẩm này.</div>}
                                  </>
                                )
                              })()}
                              {buys && (bs.length === 0 ? <div>Chưa có phiếu nhập trong 400 ngày gần nhất.</div> : (
                                <div>
                                  <div className="mem-caption">Các đợt nhập gần nhất (giá chưa VAT / {ch?.unit})</div>
                                  {bs.map((b) => (
                                    <div key={b.gr_id}>{vnDate(b.date.slice(0, 10))} · <b>{price(b.price)}</b> · {num(b.qty)} {ch?.unit} · {b.supplier}</div>
                                  ))}
                                </div>
                              ))}
                              {buys && moved && (kind === 'nvl' || imps.length > 0) && (
                                imps.length === 0 ? <div>Không có món bán nào dùng NVL này.</div> : (
                                  <div>
                                    <div className="mem-caption">{imps.length} món dùng · dự báo cost/phần đổi theo giá nhập mới</div>
                                    {imps.slice(0, 20).map((i) => (
                                      <div key={i.recipe.recipe_id}>{i.recipe.item_name}{i.recipe.channel ? ` · ${i.recipe.channel}` : ''}: <b>{(i.delta! >= 0 ? '+' : '') + num(i.delta!)}đ</b>{i.via.length > 0 && <span className="mem-caption"> (qua {i.via.join(' → ')})</span>}</div>
                                    ))}
                                  </div>
                                )
                              )}
                            </div>
        </td>
      </tr>
    )
  }

  // dòng tiêu đề nhóm hàng hoá chi tiết, chèn trước mặt hàng đầu tiên của mỗi nhóm
  // dòng tiêu đề nhóm hàng hoá chi tiết, bấm để sổ xuống / thu gọn
  const expandAll = !!q.trim() || onlyUp
  function headRow(sg: string | null, prevSg: string | null | undefined, cols: number, count: number, extra: string) {
    if (!sg || prevSg === sg) return null
    const on = expandAll || openSubs.has(sg)
    return (
      <tr key={'h-' + sg} onClick={() => !expandAll && toggleSub(sg)} style={{ cursor: expandAll ? undefined : 'pointer', background: '#f6f8f5' }}>
        <td colSpan={cols} style={{ padding: '10px 10px' }}>
          <span style={{ position: 'sticky', left: 10 }}>
            <span aria-hidden style={{ display: 'inline-block', width: 16, color: 'var(--mem-muted)' }}>{on ? '▾' : '▸'}</span>
            <b>{sg}</b> <span className="mem-caption">· {count} mặt hàng{extra}</span>
          </span>
        </td>
      </tr>
    )
  }
  const countSub = (names: string[]) => { const m = new Map<string, number>(); for (const n of names) { const sg = subgroupOf(kind, n); if (sg) m.set(sg, (m.get(sg) ?? 0) + 1) } return m }

  async function exportFile() {
    if (byDay) {
      await exportXlsx(`gia-nhap-theo-ngay-${kind}-${ym}`, ['Mã hàng', 'Tên', 'Nhóm', 'ĐVT', 'Đầu tháng', ...dayList.map((d) => String(d).padStart(2, '0')), 'Cuối tháng', 'Tăng/giảm cả tháng'],
        dayRows.map((r) => [r.item_id, r.item_name, subgroupOf(kind, r.item_name) ?? '', r.unit, r.base ?? '', ...dayList.map((d) => r.days.get(d)?.price ?? ''), r.last ?? '', r.pct ?? '']))
      return
    }
    if (!buys) {
      await exportXlsx(`gia-${kind}-${month}`, ['Mã hàng', 'Tên', 'ĐVT', `Giá vốn ${pl}`, `Giá vốn ${ml}`, 'Tăng/giảm giá vốn'],
        rows.map(({ c }) => [c.item_id, c.item_name, c.unit, gvPrev(c) ?? '', gv(c) ?? '', gvPct(c) ?? '']))
      return
    }
    await exportXlsx(`gia-${kind}-${month}`, ['Mã hàng', 'Tên', 'Nhóm', 'ĐVT', 'Giá nhập cuối', 'Ngày nhập', 'Tăng/giảm so đợt trước', 'NCC', `Giá vốn ${pl}`, `Giá vốn ${ml}`, 'Tăng/giảm giá vốn'],
      rows.map(({ c, ch }) => [c.item_id, c.item_name, subgroupOf(kind, c.item_name) ?? '', c.unit, ch?.last.price ?? '', ch ? vnDate(ch.last.date.slice(0, 10)) : '', ch?.pct ?? '', ch?.last.supplier ?? '', gvPrev(c) ?? '', gv(c) ?? '', gvPct(c) ?? '']))
  }

  return (
    <div className="stack">
      <PageHead
        title="Giá nguyên vật liệu"
        sub="Giá nhập theo từng ngày trong tháng (phiếu nhập Inventory) và giá vốn theo tháng, chia nhóm theo loại hàng trên Inventory. Bấm một dòng để xem các đợt nhập và món bị ảnh hưởng."
        right={<button className="mem-btn" onClick={() => void exportFile()} disabled={byDay ? !dayRows.length : !rows.length}><IconDownload /> Xuất Excel</button>}
      />
      {d.loading ? <Loading /> : d.error ? <ErrorBox error={d.error} retry={d.reload} /> : !data?.run ? (
        <Empty title="Chưa có dữ liệu Inventory" hint="Chạy migration 0042 trong Supabase, rồi chạy skill cập nhật Inventory trên máy Mac." />
      ) : (
        <div className="mem-card stack">
          <div className="mem-caption">Inventory tính giá vốn {dt(data.run.cost_run_at)} · cập nhật lên workspace {dt(data.run.ran_at)}</div>
          {(
            <div className="row">
              <div className="seg" role="tablist" aria-label="Cách xem">
                <button className={view === 'ngay' ? 'on' : ''} onClick={() => { setView('ngay'); setOpen(null); if (kind === 'btp') setKind('nvl') }}>Giá nhập theo ngày</button>
                <button className={view === 'von' ? 'on' : ''} onClick={() => { setView('von'); setOpen(null) }}>Giá vốn theo tháng</button>
              </div>
              {byDay && (
                <div className="row" style={{ gap: 6 }}>
                  <button className="mem-btn" disabled={monthIdx <= 0} onClick={() => setYm(months[monthIdx - 1])} aria-label="Tháng trước">‹</button>
                  <b style={{ whiteSpace: 'nowrap' }}>Tháng {ym.slice(5, 7)}/{ym.slice(0, 4)}</b>
                  <button className="mem-btn" disabled={monthIdx < 0 || monthIdx >= months.length - 1} onClick={() => setYm(months[monthIdx + 1])} aria-label="Tháng sau">›</button>
                </div>
              )}
            </div>
          )}
          <div className="row">
            <div className="seg" role="tablist" aria-label="Nhóm hàng" style={{ flexWrap: 'wrap' }}>
              {[...ITEM_GROUPS.slice(0, 1), ...(view === 'von' ? [{ id: 'btp' as const, name: 'Bán thành phẩm' }] : []), ...ITEM_GROUPS.slice(1)].filter((g) => counts.get(g.id)).map((g) => (
                <button key={g.id} className={kind === g.id ? 'on' : ''} style={{ whiteSpace: 'nowrap' }} onClick={() => { setKind(g.id); setOpen(null) }}>{g.name} <span className="mem-caption">{shownCounts.get(g.id) ?? 0}</span></button>
              ))}
            </div>
            {byDay && (
              <label className="row" style={{ gap: 6, fontSize: 13 }}>
                <input type="checkbox" checked={onlyBought} onChange={(e) => setOnlyBought(e.target.checked)} /> Chỉ hàng có nhập trong tháng ({boughtCount})
              </label>
            )}
            {buys && (
              <label className="row" style={{ gap: 6, fontSize: 13 }}>
                <input type="checkbox" checked={onlyUp} onChange={(e) => setOnlyUp(e.target.checked)} /> Chỉ hàng tăng giá ≥ {pct(ALERT_PCT)} {byDay ? 'trong tháng' : '(60 ngày)'}
              </label>
            )}
            {kind !== 'btp' && hidden.length > 0 && (
              <label className="row" style={{ gap: 6, fontSize: 13 }} title="Mặc định ẩn hàng không có phiếu nhập nào trong 6 tháng gần nhất">
                <input type="checkbox" checked={showOld} onChange={(e) => setShowOld(e.target.checked)} /> Hiện cả hàng không nhập 6 tháng ({hidden.filter((i) => i.group === kind).length})
              </label>
            )}
            {subgroupOf(kind, '') != null && !expandAll && (() => {
              const all = subgroupOrder(kind).every((sg) => openSubs.has(sg))
              return <button className="mem-btn" onClick={() => setOpenSubs(all ? new Set() : new Set(subgroupOrder(kind)))}>{all ? 'Thu gọn hết' : 'Mở hết các nhóm'}</button>
            })()}
            <input className="input" style={{ width: 200 }} placeholder="Tìm tên hoặc mã" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm" />
          </div>

          {byDay ? (dayRows.length === 0 ? <Empty title={onlyUp ? 'Không có mặt hàng nào tăng giá đáng kể trong tháng' : 'Không có mặt hàng nào'} /> : (
            <div style={{ overflowX: 'auto' }}>
              <table className="tbl keep" style={{ width: 'auto' }}>
                <thead>
                  <tr>
                    <th style={{ ...th, ...stick(0, 40) }}>STT</th><th style={{ ...th, ...stick(40, 110) }}>Mã hàng</th><th style={{ ...th, ...stick(150) }}>{kindName}</th><th style={th}>ĐVT</th><th style={th}>Đầu tháng</th>
                    {dayList.map((d) => {
                      const future = ym === todayYm && d > todayD
                      return <th key={d} style={{ ...th, padding: '6px 4px', minWidth: 52, opacity: future ? 0.45 : 1 }}><div>{String(d).padStart(2, '0')}</div><div style={{ fontWeight: 600 }}>{wd(d)}</div></th>
                    })}
                    <th style={th}>Cuối tháng</th><th style={th}>Tăng/giảm<br />cả tháng</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const subCount = countSub(dayRows.map((x) => x.item_name))
                    const subBought = countSub(dayRows.filter((x) => x.days.size).map((x) => x.item_name))
                    const subUp = countSub(dayRows.filter((x) => x.pct != null && x.pct >= ALERT_PCT).map((x) => x.item_name))
                    let n = 0
                    return dayRows.slice(0, 600).map((r, i, arr) => {
                    const c = itemById.get(r.item_id)!
                    const isOpen = open === r.item_id
                    const sg = subgroupOf(kind, r.item_name)
                    const prevSg = i ? subgroupOf(kind, arr[i - 1].item_name) : undefined
                    if (sg !== prevSg) n = 0
                    n++
                    const shown = !sg || expandAll || openSubs.has(sg)
                    const up = subUp.get(sg ?? '') ?? 0
                    return [
                      headRow(sg, prevSg, nDays + 7, subCount.get(sg ?? '') ?? 0, ` · ${subBought.get(sg ?? '') ?? 0} có nhập trong tháng${up ? ` · ${up} tăng giá ≥ ${pct(ALERT_PCT)}` : ''}`),
                      shown && <tr key={r.item_id} onClick={() => setOpen(isOpen ? null : r.item_id)} style={{ cursor: 'pointer' }}>
                        <td className="num mem-caption" style={stick(0, 40)}>{n}</td>
                        <td className="mem-caption" style={{ ...stick(40, 110), ...ellip }} title={r.item_id}>{r.item_id}</td>
                        <td style={{ ...stick(150), ...ellip, maxWidth: 260 }} title={r.item_name}>{r.item_name}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{r.unit}</td>
                        <td className="num">{price(r.base)}</td>
                        {dayList.map((d) => {
                          const b = r.days.get(d)
                          if (!b) return <td key={d} style={{ padding: '6px 4px', borderLeft: '1px solid #f0f3ef' }} />
                          return (
                            <td key={d} style={{ padding: '6px 6px', borderLeft: '1px solid #f0f3ef', whiteSpace: 'nowrap', textAlign: 'center', fontVariantNumeric: 'tabular-nums' }} title={`${b.suppliers.join(', ') || 'Không rõ NCC'} · ${num(b.qty)} ${r.unit}`}>
                              <b>{price(b.price)}</b>
                              {b.pct != null && Math.abs(b.pct) >= 0.0005 && <div style={{ fontSize: 11, color: tone(b.pct) ?? 'var(--mem-muted)', fontWeight: Math.abs(b.pct) >= ALERT_PCT ? 800 : 600 }}>{signed(b.pct)}</div>}
                            </td>
                          )
                        })}
                        <td className="num"><b>{price(r.last)}</b></td>
                        {pctCell(r.pct)}
                      </tr>,
                      shown && isOpen && detailRow(c, changes.get(r.item_id) ?? null, nDays + 7),
                    ]
                  }) })()}
                </tbody>
              </table>
            </div>
          )) : rows.length === 0 ? <Empty title={onlyUp ? 'Không có mặt hàng nào tăng giá đáng kể' : 'Không có dòng nào'} /> : (
            <div className="table-wrap">
              <table className="tbl keep">
                <thead>
                  <tr>
                    <th style={th} rowSpan={2}>STT</th><th style={th} rowSpan={2}>Mã hàng</th><th style={th} rowSpan={2}>{kindName}</th><th style={th} rowSpan={2}>ĐVT</th>
                    {buys && <th style={th} colSpan={3}>Giá nhập</th>}
                    <th style={th} colSpan={3}>Giá vốn</th>
                    {buys && <th style={th} rowSpan={2}>Nhà cung cấp</th>}
                  </tr>
                  <tr>
                    {buys && <><th style={th}>Đợt cuối</th><th style={th}>Ngày</th><th style={th}>Tăng/giảm</th></>}
                    <th style={th}>{pl}</th><th style={th}>{ml}</th><th style={th}>Tăng/giảm</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const subCount = countSub(rows.map((x) => x.c.item_name))
                    let n = 0
                    return rows.slice(0, 600).map(({ c, ch }, i, arr) => {
                    const isOpen = open === c.item_id
                    const cols = buys ? 12 : 8
                    const sg = onlyUp ? null : subgroupOf(kind, c.item_name)
                    const prevSg = i ? (onlyUp ? null : subgroupOf(kind, arr[i - 1].c.item_name)) : undefined
                    if (sg !== prevSg) n = 0
                    n++
                    const shown = !sg || expandAll || openSubs.has(sg)
                    return [
                      headRow(sg, prevSg, cols, subCount.get(sg ?? '') ?? 0, ''),
                      shown && <tr key={c.item_id} onClick={() => setOpen(isOpen ? null : c.item_id)} style={{ cursor: 'pointer' }}>
                        <td className="num mem-caption">{n}</td>
                        <td className="mem-caption" style={{ whiteSpace: 'nowrap' }}>{c.item_id}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{c.item_name}</td>
                        <td>{c.unit}</td>
                        {buys && <>
                          <td className="num"><b>{price(ch?.last.price)}</b></td>
                          <td className="num">{ch ? vnDate(ch.last.date.slice(0, 10)) : '—'}</td>
                          {pctCell(ch?.pct ?? null)}
                        </>}
                        <td className="num">{price(gvPrev(c))}</td>
                        <td className="num"><b>{price(gv(c))}</b></td>
                        {pctCell(gvPct(c))}
                        {buys && <td title={ch?.last.supplier} style={{ whiteSpace: 'nowrap', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis' }}>{ch?.last.supplier || '—'}</td>}
                      </tr>,
                      shown && isOpen && detailRow(c, ch, cols),
                    ]
                  }) })()}
                </tbody>
              </table>
            </div>
          )}
          {byDay ? (
            <div className="mem-caption">Mỗi ô là giá nhập chưa VAT trong ngày (nhiều phiếu thì lấy bình quân theo lượng), dòng dưới là mức tăng/giảm so lần nhập trước (không ghi gì là giá giữ nguyên). Hàng không nhập trong tháng để trống các ngày. Đầu tháng là giá lần nhập cuối trước tháng này. Rê chuột lên ô để xem nhà cung cấp và số lượng; bấm một dòng để xem món bị ảnh hưởng.</div>
          ) : !buys ? <div className="mem-caption">Giá vốn là giá Inventory tính cho kho Bếp TT (không có thì bình quân các kho). Bấm một dòng để xem công thức.</div> : <div className="mem-caption">Giá nhập chưa VAT, gộp theo phiếu. Giá vốn là giá Inventory tính cho kho Bếp TT (không có thì bình quân các kho).</div>}
        </div>
      )}
    </div>
  )
}
