import { useMemo, useState } from 'react'
import { exportXlsx } from '../../core/excel'
import { num, pct, vnDate } from '../../core/format'
import { IconDownload } from '../../core/icons'
import { Empty, ErrorBox, Loading, PageHead, useAsync } from '../../core/ui'
import { DAY, dt, lastSync, loadCosts, loadItemClasses, loadPurchases, loadRecipes, prevMonthOf } from './invData'
import { ALERT_PCT, ITEM_GROUPS, WAREHOUSES, batchesOf, costTable, dishImpacts, impactOf, itemGroup, nvlSubgroup, priceChanges, type CostLine, type ItemGroup } from './invLogic'
import { RecipeTable, makeCostLookup } from './RecipeView'

async function load() {
  const { run, month } = await lastSync()
  const months = month ? [month, prevMonthOf(month)] : []
  if (!run) return null
  const [costs, lines, recipes, classes] = await Promise.all([
    loadCosts(months), loadPurchases(new Date(Date.now() - 400 * DAY).toISOString()), loadRecipes(), loadItemClasses(),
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

  const data = d.data
  const month = data?.month ?? ''
  const cost = useMemo(() => (data ? costTable(data.costs, month, data.prev) : []), [data, month])
  const changes = useMemo(() => new Map((data ? priceChanges(data.lines, true) : []).map((c) => [c.item_id, c])), [data])
  const active = useMemo(() => (data?.recipes ?? []).filter((r) => r.active), [data])
  const lookup = useMemo(() => makeCostLookup(data?.costs ?? [], month), [data, month])
  // mỗi mặt hàng mua vào (không phải món, không phải BTP) xếp vào một nhóm theo loại hàng Inventory;
  // hàng có phiếu nhập nhưng chưa có giá vốn (công cụ, hoá phẩm…) vẫn hiện để xem giá nhập
  const items = useMemo(() => {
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
  const counts = useMemo(() => { const m = new Map<string, number>(); for (const i of items) m.set(i.group, (m.get(i.group) ?? 0) + 1); return m }, [items])
  const buys = kind !== 'btp'
  const match = (s: string) => !q || s.toLowerCase().includes(q.trim().toLowerCase())
  const recent = (iso: string) => Date.now() - +new Date(iso) < 60 * DAY

  const rows = items
    .filter((c) => c.group === kind && match(c.item_name + ' ' + c.item_id))
    .map((c) => ({ c, ch: changes.get(c.item_id) ?? null }))
    .filter(({ ch }) => !onlyUp || (ch?.pct != null && ch.pct >= ALERT_PCT && recent(ch.last.date)))
    .sort((a, b) => onlyUp ? (b.ch?.pct ?? 0) - (a.ch?.pct ?? 0) : (b.ch?.last.date ?? '').localeCompare(a.ch?.last.date ?? '') || a.c.item_name.localeCompare(b.c.item_name, 'vi'))
  const gv = (c: CostLine) => c.byWh.KBTT ?? c.avg
  const kindName = kind === 'btp' ? 'Bán thành phẩm' : ITEM_GROUPS.find((g) => g.id === kind)!.name
  const ml = month ? `T${Number(month.slice(5, 7))}` : ''
  const pl = data?.prev ? `T${Number(data.prev.slice(5, 7))}` : ''

  async function exportFile() {
    await exportXlsx(`gia-${kind}-${month}`, ['Mã', 'Tên', 'ĐVT', 'Giá nhập cuối', 'Ngày nhập', 'Tăng/giảm so đợt trước', 'NCC', `Giá vốn ${pl}`, `Giá vốn ${ml}`, 'Tăng/giảm giá vốn'],
      rows.map(({ c, ch }) => [c.item_id, c.item_name, c.unit, ch?.last.price ?? '', ch ? vnDate(ch.last.date.slice(0, 10)) : '', ch?.pct ?? '', ch?.last.supplier ?? '', c.prevByWh.KBTT ?? c.prevAvg ?? '', gv(c) ?? '', c.pct ?? '']))
  }

  return (
    <div className="stack">
      <PageHead
        title="Giá nguyên vật liệu"
        sub="Giá nhập từng đợt theo phiếu nhập Inventory, chia nhóm theo loại hàng trên Inventory. Bấm một dòng để xem các đợt nhập, món bị ảnh hưởng hoặc công thức bán thành phẩm."
        right={<button className="mem-btn" onClick={() => void exportFile()} disabled={!rows.length}><IconDownload /> Xuất Excel</button>}
      />
      {d.loading ? <Loading /> : d.error ? <ErrorBox error={d.error} retry={d.reload} /> : !data?.run ? (
        <Empty title="Chưa có dữ liệu Inventory" hint="Chạy migration 0042 trong Supabase, rồi chạy skill cập nhật Inventory trên máy Mac." />
      ) : (
        <div className="mem-card stack">
          <div className="mem-caption">Inventory tính giá vốn {dt(data.run.cost_run_at)} · cập nhật lên workspace {dt(data.run.ran_at)}</div>
          <div className="row">
            <div className="seg" role="tablist" aria-label="Nhóm hàng" style={{ flexWrap: 'wrap' }}>
              {[...ITEM_GROUPS.slice(0, 1), { id: 'btp' as const, name: 'Bán thành phẩm' }, ...ITEM_GROUPS.slice(1)].filter((g) => counts.get(g.id)).map((g) => (
                <button key={g.id} className={kind === g.id ? 'on' : ''} style={{ whiteSpace: 'nowrap' }} onClick={() => { setKind(g.id); setOpen(null) }}>{g.name} <span className="mem-caption">{counts.get(g.id)}</span></button>
              ))}
            </div>
            {buys && (
              <label className="row" style={{ gap: 6, fontSize: 13 }}>
                <input type="checkbox" checked={onlyUp} onChange={(e) => setOnlyUp(e.target.checked)} /> Chỉ hàng tăng giá ≥ {pct(ALERT_PCT)} (60 ngày)
              </label>
            )}
            <input className="input" style={{ width: 200 }} placeholder="Tìm tên hoặc mã" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm" />
          </div>

          {rows.length === 0 ? <Empty title={onlyUp ? 'Không có mặt hàng nào tăng giá đáng kể' : 'Không có dòng nào'} /> : (
            <div className="table-wrap">
              <table className="tbl keep">
                <thead>
                  <tr>
                    <th style={th} rowSpan={2}>{kindName}</th>{kind === 'nvl' ? <th style={th} rowSpan={2}>Nhóm</th> : null}<th style={th} rowSpan={2}>ĐVT</th>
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
                  {rows.slice(0, 400).map(({ c, ch }) => {
                    const isOpen = open === c.item_id
                    const cols = (buys ? 9 : 5) + (kind === 'nvl' ? 1 : 0)
                    const bs = isOpen ? batchesOf(data.lines, c.item_id).slice(0, 8) : []
                    const imps = isOpen && ch?.prev ? dishImpacts(impactOf(c.item_id, ch.unit, ch.last.price - ch.prev.price, active), active).filter((i) => i.delta != null).sort((a, b) => Math.abs(b.delta!) - Math.abs(a.delta!)) : []
                    return [
                      <tr key={c.item_id} onClick={() => setOpen(isOpen ? null : c.item_id)} style={{ cursor: 'pointer' }}>
                        <td style={{ whiteSpace: 'nowrap' }}>{c.item_name}</td>
                        {kind === 'nvl' ? <td className="mem-caption" style={{ whiteSpace: 'nowrap' }}>{nvlSubgroup(c.cls) || '—'}</td> : null}
                        <td>{c.unit}</td>
                        {buys && <>
                          <td className="num"><b>{price(ch?.last.price)}</b></td>
                          <td className="num">{ch ? vnDate(ch.last.date.slice(0, 10)) : '—'}</td>
                          {pctCell(ch?.pct ?? null)}
                        </>}
                        <td className="num">{price(c.prevByWh.KBTT ?? c.prevAvg)}</td>
                        <td className="num"><b>{price(gv(c))}</b></td>
                        {pctCell(c.pct)}
                        {buys && <td title={ch?.last.supplier} style={{ whiteSpace: 'nowrap', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis' }}>{ch?.last.supplier || '—'}</td>}
                      </tr>,
                      isOpen && (
                        <tr key={c.item_id + '-x'} className="sub">
                          <td colSpan={cols}>
                            <div className="stack" style={{ gap: 8 }}>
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
                              {buys && ch?.prev && (kind === 'nvl' || imps.length > 0) && (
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
                      ),
                    ]
                  })}
                </tbody>
              </table>
            </div>
          )}
          <div className="mem-caption">Giá nhập chưa VAT, gộp theo phiếu. Giá vốn là giá Inventory tính cho kho Bếp TT (không có thì bình quân các kho).</div>
        </div>
      )}
    </div>
  )
}
