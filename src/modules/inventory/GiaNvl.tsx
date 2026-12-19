import { useMemo, useState } from 'react'
import { exportXlsx } from '../../core/excel'
import { num, pct, vnDate } from '../../core/format'
import { IconDownload } from '../../core/icons'
import { Empty, ErrorBox, Loading, PageHead, useAsync } from '../../core/ui'
import { DAY, dt, lastSync, loadCosts, loadPurchases, loadRecipes, prevMonthOf } from './invData'
import { ALERT_PCT, WAREHOUSES, batchesOf, costTable, dishImpacts, impactOf, priceChanges } from './invLogic'

async function load() {
  const { run, month } = await lastSync()
  const months = month ? [month, prevMonthOf(month)] : []
  if (!run) return null
  const [costs, lines, recipes] = await Promise.all([
    loadCosts(months), loadPurchases(new Date(Date.now() - 400 * DAY).toISOString()), loadRecipes(),
  ])
  return { run, month, prev: months[1] ?? null, costs, lines, recipes }
}

const th = { textAlign: 'center' as const }
const price = (v: number | null | undefined) => (v == null || !v ? '—' : v >= 100 ? num(v) : v.toLocaleString('vi-VN', { maximumFractionDigits: 2 }))
const tone = (p: number | null) => (p == null ? undefined : p >= ALERT_PCT ? 'var(--danger, #c62828)' : p <= -ALERT_PCT ? 'var(--ok, #2e7d32)' : undefined)
const pctCell = (p: number | null) => (
  <td className="num" style={{ color: tone(p), fontWeight: p != null && Math.abs(p) >= ALERT_PCT ? 800 : undefined }}>{p == null ? '—' : (p > 0 ? '+' : '') + pct(p)}</td>
)

/**
 * Giá nguyên vật liệu: giá nhập theo từng đợt (phiếu nhập Inventory) và giá vốn tháng của NVL, bán thành phẩm.
 * Bấm một dòng: các đợt nhập gần nhất và món bị ảnh hưởng (mức đổi cost/phần là DỰ BÁO).
 */
export default function GiaNvl() {
  const d = useAsync(load, [])
  const [kind, setKind] = useState<'nvl' | 'btp'>('nvl')
  const [onlyUp, setOnlyUp] = useState(false)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)

  const data = d.data
  const month = data?.month ?? ''
  const cost = useMemo(() => (data ? costTable(data.costs, month, data.prev) : []), [data, month])
  const changes = useMemo(() => new Map((data ? priceChanges(data.lines) : []).map((c) => [c.item_id, c])), [data])
  const active = useMemo(() => (data?.recipes ?? []).filter((r) => r.active), [data])
  const match = (s: string) => !q || s.toLowerCase().includes(q.trim().toLowerCase())
  const recent = (iso: string) => Date.now() - +new Date(iso) < 60 * DAY

  const rows = cost
    .filter((c) => c.kind === kind && match(c.item_name + ' ' + c.item_id))
    .map((c) => ({ c, ch: changes.get(c.item_id) ?? null }))
    .filter(({ ch }) => !onlyUp || (ch?.pct != null && ch.pct >= ALERT_PCT && recent(ch.last.date)))
    .sort((a, b) => onlyUp ? (b.ch?.pct ?? 0) - (a.ch?.pct ?? 0) : (b.ch?.last.date ?? '').localeCompare(a.ch?.last.date ?? '') || a.c.item_name.localeCompare(b.c.item_name, 'vi'))
  const gv = (c: (typeof cost)[number]) => c.byWh.KBTT ?? c.avg
  const ml = month ? `T${Number(month.slice(5, 7))}` : ''
  const pl = data?.prev ? `T${Number(data.prev.slice(5, 7))}` : ''

  async function exportFile() {
    await exportXlsx(`gia-${kind}-${month}`, ['Mã', 'Tên', 'ĐVT', 'Giá nhập cuối', 'Ngày nhập', 'Đổi so đợt trước', 'NCC', `Giá vốn ${ml}`, `Giá vốn ${pl}`, 'Đổi giá vốn'],
      rows.map(({ c, ch }) => [c.item_id, c.item_name, c.unit, ch?.last.price ?? '', ch ? vnDate(ch.last.date.slice(0, 10)) : '', ch?.pct ?? '', ch?.last.supplier ?? '', gv(c) ?? '', c.prevByWh.KBTT ?? c.prevAvg ?? '', c.pct ?? '']))
  }

  return (
    <div className="stack">
      <PageHead
        title="Giá nguyên vật liệu"
        sub="Giá nhập từng đợt theo phiếu nhập Inventory và giá vốn tháng của NVL, bán thành phẩm. Bấm một dòng để xem các đợt nhập và món bị ảnh hưởng."
        right={<button className="mem-btn" onClick={() => void exportFile()} disabled={!rows.length}><IconDownload /> Xuất Excel</button>}
      />
      {d.loading ? <Loading /> : d.error ? <ErrorBox error={d.error} retry={d.reload} /> : !data?.run ? (
        <Empty title="Chưa có dữ liệu Inventory" hint="Chạy migration 0042 trong Supabase, rồi chạy skill cập nhật Inventory trên máy Mac." />
      ) : (
        <div className="mem-card stack">
          <div className="mem-caption">Inventory tính giá vốn {dt(data.run.cost_run_at)} · cập nhật lên workspace {dt(data.run.ran_at)}</div>
          <div className="row">
            <div className="seg" role="tablist" aria-label="Loại hàng">
              <button className={kind === 'nvl' ? 'on' : ''} onClick={() => setKind('nvl')}>Nguyên vật liệu</button>
              <button className={kind === 'btp' ? 'on' : ''} onClick={() => setKind('btp')}>Bán thành phẩm</button>
            </div>
            {kind === 'nvl' && (
              <label className="row" style={{ gap: 6, fontSize: 13 }}>
                <input type="checkbox" checked={onlyUp} onChange={(e) => setOnlyUp(e.target.checked)} /> Chỉ NVL tăng giá ≥ {pct(ALERT_PCT)} (60 ngày)
              </label>
            )}
            <input className="input" style={{ width: 200 }} placeholder="Tìm tên hoặc mã" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm" />
          </div>

          {rows.length === 0 ? <Empty title={onlyUp ? 'Không có NVL nào tăng giá đáng kể' : 'Không có dòng nào'} /> : (
            <div className="table-wrap">
              <table className="tbl keep">
                <thead>
                  <tr>
                    <th style={th} rowSpan={2}>{kind === 'nvl' ? 'Nguyên vật liệu' : 'Bán thành phẩm'}</th><th style={th} rowSpan={2}>ĐVT</th>
                    {kind === 'nvl' && <th style={th} colSpan={4}>Giá nhập</th>}
                    <th style={th} colSpan={3}>Giá vốn</th>
                  </tr>
                  <tr>
                    {kind === 'nvl' && <><th style={th}>Đợt cuối</th><th style={th}>Ngày</th><th style={th}>Đổi</th><th style={th}>NCC</th></>}
                    <th style={th}>{ml}</th><th style={th}>{pl}</th><th style={th}>Đổi</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 400).map(({ c, ch }) => {
                    const isOpen = open === c.item_id
                    const cols = kind === 'nvl' ? 9 : 5
                    const bs = isOpen ? batchesOf(data.lines, c.item_id).slice(0, 8) : []
                    const imps = isOpen && ch?.prev ? dishImpacts(impactOf(c.item_id, ch.unit, ch.last.price - ch.prev.price, active), active).filter((i) => i.delta != null).sort((a, b) => Math.abs(b.delta!) - Math.abs(a.delta!)) : []
                    return [
                      <tr key={c.item_id} onClick={() => setOpen(isOpen ? null : c.item_id)} style={{ cursor: 'pointer' }}>
                        <td style={{ whiteSpace: 'nowrap' }}>{c.item_name}</td>
                        <td>{c.unit}</td>
                        {kind === 'nvl' && <>
                          <td className="num"><b>{price(ch?.last.price)}</b></td>
                          <td className="num">{ch ? vnDate(ch.last.date.slice(0, 10)) : '—'}</td>
                          {pctCell(ch?.pct ?? null)}
                          <td style={{ whiteSpace: 'nowrap' }}>{ch?.last.supplier || '—'}</td>
                        </>}
                        <td className="num">{price(gv(c))}</td>
                        <td className="num">{price(c.prevByWh.KBTT ?? c.prevAvg)}</td>
                        {pctCell(c.pct)}
                      </tr>,
                      isOpen && (
                        <tr key={c.item_id + '-x'} className="sub">
                          <td colSpan={cols}>
                            <div className="stack" style={{ gap: 8 }}>
                              {kind === 'btp' && (
                                <div>Giá vốn theo kho: {WAREHOUSES.filter((w) => c.byWh[w.id]).map((w) => `${w.name} ${price(c.byWh[w.id])}`).join(' · ') || '—'}</div>
                              )}
                              {kind === 'nvl' && (bs.length === 0 ? <div>Chưa có phiếu nhập trong 400 ngày gần nhất.</div> : (
                                <div>
                                  <div className="mem-caption">Các đợt nhập gần nhất (giá chưa VAT / {ch?.unit})</div>
                                  {bs.map((b) => (
                                    <div key={b.gr_id}>{vnDate(b.date.slice(0, 10))} · <b>{price(b.price)}</b> · {num(b.qty)} {ch?.unit} · {b.supplier}</div>
                                  ))}
                                </div>
                              ))}
                              {kind === 'nvl' && ch?.prev && (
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
