import { useMemo, useState } from 'react'
import { exportXlsx } from '../../core/excel'
import { num, pct, vnDate } from '../../core/format'
import { IconDownload } from '../../core/icons'
import { isDemo, sb } from '../../core/supabase'
import { Empty, ErrorBox, Loading, PageHead, useAsync } from '../../core/ui'
import {
  ALERT_PCT, WAREHOUSES, costTable, dishImpacts, impactOf, priceChanges,
  type CostRow, type PurchaseLine, type Recipe,
} from './invLogic'

interface SyncRun { ran_at: string; cost_run_at: string | null }

async function selectAll<T>(table: string, cols: string, filter: (q: any) => any = (q) => q): Promise<T[]> {
  if (isDemo) return []
  const out: T[] = []
  for (let page = 0; ; page++) {
    const { data, error } = await filter(sb().from(table).select(cols)).range(page * 1000, page * 1000 + 999)
    if (error) throw error
    out.push(...((data ?? []) as T[]))
    if ((data?.length ?? 0) < 1000) break
  }
  return out
}

async function load() {
  if (isDemo) return { costs: [] as CostRow[], lines: [] as PurchaseLine[], recipes: [] as Recipe[], run: null as SyncRun | null, months: [] as string[] }
  const { data: runs, error } = await sb().from('inv_sync_runs').select('ran_at,cost_run_at').order('ran_at', { ascending: false }).limit(1)
  if (error) throw error
  const { data: ms } = await sb().from('inv_cost_monthly').select('month').order('month', { ascending: false }).limit(1)
  const last = ms?.[0]?.month as string | undefined
  const months: string[] = []
  if (last) {
    const d = new Date(last + 'T00:00:00Z')
    months.push(last, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 10))
  }
  const from = new Date(Date.now() - 400 * 86400e3).toISOString()
  const [costs, lines, recipes] = await Promise.all([
    months.length ? selectAll<CostRow>('inv_cost_monthly', 'month,warehouse_id,item_id,item_name,unit,avg_price,source,computed_at', (q) => q.in('month', months)) : Promise.resolve([]),
    selectAll<PurchaseLine>('inv_purchase_lines', 'line_key,gr_id,gr_date,warehouse_id,supplier_name,item_id,item_name,main_unit,main_qty,main_price,amount', (q) => q.gte('gr_date', from)),
    selectAll<Recipe>('inv_recipes', '*'),
  ])
  return { costs, lines, recipes, run: (runs?.[0] as SyncRun) ?? null, months }
}

const th = { textAlign: 'center' as const }
const price = (v: number | null | undefined) => (v == null || !v ? '—' : v >= 100 ? num(v) : v.toLocaleString('vi-VN', { maximumFractionDigits: 2 }))
const dt = (s: string | null | undefined) => (s ? new Date(s).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—')
const tone = (p: number | null) => (p == null ? undefined : p >= ALERT_PCT ? 'var(--danger, #c62828)' : p <= -ALERT_PCT ? 'var(--ok, #2e7d32)' : undefined)
const pctCell = (p: number | null) => <td className="num" style={{ color: tone(p), fontWeight: p != null && Math.abs(p) >= ALERT_PCT ? 800 : undefined }}>{p == null ? '—' : (p > 0 ? '+' : '') + pct(p)}</td>
const DAY = 86400e3

/**
 * Giá vốn & giá nhập (đồng bộ từ iPOS Inventory bằng skill "cap-nhat-inventory").
 * Cost món = giá vốn Inventory, không tự tính lại; dự báo từ giá nhập mới luôn ghi rõ "dự báo".
 */
export default function InvCost() {
  const d = useAsync(load, [])
  const [tab, setTab] = useState<'cost' | 'price' | 'recipe'>('cost')
  const [kind, setKind] = useState<'mon' | 'btp' | 'nvl'>('mon')
  const [q, setQ] = useState('')
  const [onlyUp, setOnlyUp] = useState(true)
  const [open, setOpen] = useState<string | null>(null)

  const data = d.data
  const month = data?.months[0] ?? ''
  const cost = useMemo(() => (data ? costTable(data.costs, month, data.months[1] ?? null) : []), [data, month])
  const changes = useMemo(() => (data ? priceChanges(data.lines) : []), [data])
  const active = useMemo(() => (data?.recipes ?? []).filter((r) => r.active), [data])
  const nameCost = useMemo(() => new Map(cost.map((c) => [c.item_id, c])), [cost])
  const match = (s: string) => !q || s.toLowerCase().includes(q.trim().toLowerCase())

  const costRows = cost.filter((c) => c.kind === kind && match(c.item_name + ' ' + c.item_id)).sort((a, b) => a.item_name.localeCompare(b.item_name, 'vi'))
  const priceRows = changes
    .filter((c) => match(c.item_name + ' ' + c.item_id) && (!onlyUp || (c.pct != null && c.pct >= ALERT_PCT && Date.now() - +new Date(c.last.date) < 60 * DAY)))
    .sort((a, b) => (onlyUp ? (b.pct ?? 0) - (a.pct ?? 0) : b.last.date.localeCompare(a.last.date)))
  const recRows = active.filter((r) => match((r.item_name ?? '') + ' ' + r.item_id)).sort((a, b) => (b.ivt_created_at ?? '').localeCompare(a.ivt_created_at ?? ''))
  const ups7 = changes.filter((c) => c.pct != null && c.pct >= ALERT_PCT && Date.now() - +new Date(c.last.date) < 7 * DAY).length
  const new7 = active.filter((r) => r.ivt_created_at && Date.now() - +new Date(r.ivt_created_at) < 7 * DAY).length
  const whs = WAREHOUSES.filter((w) => cost.some((c) => c.byWh[w.id] != null))

  async function exportFile() {
    if (tab === 'cost') {
      await exportXlsx(`gia-von-${kind}-${month}`, ['Mã', 'Tên', 'ĐVT', ...whs.map((w) => w.name), 'Bình quân', 'Tháng trước', 'Đổi'],
        costRows.map((c) => [c.item_id, c.item_name, c.unit, ...whs.map((w) => c.byWh[w.id] ?? ''), c.avg ?? '', c.prevAvg ?? '', c.pct ?? '']))
    } else if (tab === 'price') {
      await exportXlsx('gia-nhap', ['Mã', 'Tên', 'ĐVT', 'Đợt trước', 'Giá trước', 'Đợt cuối', 'Giá cuối', 'Đổi', 'NCC'],
        priceRows.map((c) => [c.item_id, c.item_name, c.unit, c.prev ? vnDate(c.prev.date.slice(0, 10)) : '', c.prev?.price ?? '', vnDate(c.last.date.slice(0, 10)), c.last.price, c.pct ?? '', c.last.supplier]))
    } else {
      await exportXlsx('cong-thuc', ['Mã món', 'Món', 'Kênh', 'Kho', 'Số NVL', 'Tạo', 'Sửa'],
        recRows.map((r) => [r.item_id, r.item_name ?? '', r.channel ?? 'Mọi kênh', r.warehouses.join(', '), r.lines.length, r.ivt_created_at?.slice(0, 10) ?? '', r.ivt_updated_at?.slice(0, 10) ?? '']))
    }
  }

  return (
    <div className="stack">
      <PageHead
        eyebrow="Kho & hàng hoá"
        title="Giá vốn & giá nhập"
        sub="Lấy từ iPOS Inventory: cost món là giá vốn Inventory tính (không tính lại), giá nhập theo từng phiếu, công thức đang dùng. Cập nhật mỗi lần chạy skill cập nhật Inventory."
        right={<button className="mem-btn" onClick={() => void exportFile()} disabled={!data}><IconDownload /> Xuất Excel</button>}
      />
      {d.loading ? <Loading /> : d.error ? <ErrorBox error={d.error} retry={d.reload} /> : !data?.run ? (
        <Empty title="Chưa có dữ liệu Inventory" hint="Chạy skill cập nhật Inventory trên máy Mac (cần chạy migration 0042 trước)." />
      ) : (
        <div className="mem-card stack">
          <div className="mem-grid-4">
            <div><div className="mem-caption">Cập nhật lên workspace</div><div className="mem-kpi">{dt(data.run.ran_at)}</div></div>
            <div><div className="mem-caption">Inventory tính giá vốn lúc</div><div className="mem-kpi">{dt(data.run.cost_run_at)}</div><div className="mem-caption">Giá vốn tháng {month.slice(5, 7)}/{month.slice(0, 4)}</div></div>
            <div><div className="mem-caption">NVL tăng ≥ {pct(ALERT_PCT)} (7 ngày)</div><div className="mem-kpi" style={{ color: ups7 ? 'var(--danger, #c62828)' : undefined }}>{ups7}</div></div>
            <div><div className="mem-caption">Công thức mới (7 ngày)</div><div className="mem-kpi">{new7}</div><div className="mem-caption">{active.length} công thức đang dùng</div></div>
          </div>

          <div className="row">
            <div className="seg" role="tablist" aria-label="Mục xem">
              <button role="tab" aria-selected={tab === 'cost'} className={tab === 'cost' ? 'on' : ''} onClick={() => setTab('cost')}>Giá vốn</button>
              <button role="tab" aria-selected={tab === 'price'} className={tab === 'price' ? 'on' : ''} onClick={() => setTab('price')}>Giá nhập</button>
              <button role="tab" aria-selected={tab === 'recipe'} className={tab === 'recipe' ? 'on' : ''} onClick={() => setTab('recipe')}>Công thức</button>
            </div>
            {tab === 'cost' && (
              <div className="seg" role="tablist" aria-label="Loại hàng">
                <button className={kind === 'mon' ? 'on' : ''} onClick={() => setKind('mon')}>Món bán</button>
                <button className={kind === 'btp' ? 'on' : ''} onClick={() => setKind('btp')}>Bán thành phẩm</button>
                <button className={kind === 'nvl' ? 'on' : ''} onClick={() => setKind('nvl')}>NVL</button>
              </div>
            )}
            {tab === 'price' && (
              <label className="row" style={{ gap: 6, fontSize: 13 }}>
                <input type="checkbox" checked={onlyUp} onChange={(e) => setOnlyUp(e.target.checked)} /> Chỉ tăng ≥ {pct(ALERT_PCT)} trong 60 ngày
              </label>
            )}
            <input className="input" style={{ width: 220 }} placeholder="Tìm tên hoặc mã" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm" />
          </div>

          {tab === 'cost' && (
            costRows.length === 0 ? <Empty title="Không có dòng nào" /> : (
              <>
                <div className="mem-caption">Giá vốn / ĐVT theo từng kho, tháng {month.slice(5, 7)}/{month.slice(0, 4)}. Cột Đổi so cùng kho với tháng trước.</div>
                <div className="table-wrap">
                  <table className="tbl keep">
                    <thead><tr><th style={th}>Tên</th><th style={th}>ĐVT</th>{whs.map((w) => <th key={w.id} style={th}>{w.name}</th>)}<th style={th}>Tháng trước</th><th style={th}>Đổi</th></tr></thead>
                    <tbody>
                      {costRows.map((c) => (
                        <tr key={c.item_id}>
                          <td style={{ whiteSpace: 'nowrap' }}>{c.item_name} <span className="mem-caption">{c.item_id}</span></td>
                          <td>{c.unit}</td>
                          {whs.map((w) => <td key={w.id} className="num">{price(c.byWh[w.id])}</td>)}
                          <td className="num">{price(c.prevAvg)}</td>
                          {pctCell(c.pct)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )
          )}

          {tab === 'price' && (
            priceRows.length === 0 ? <Empty title={onlyUp ? 'Không có NVL nào tăng giá đáng kể' : 'Không có dòng nào'} /> : (
              <>
                <div className="mem-caption">Giá nhập chưa VAT / ĐVT chính, gộp theo phiếu. Bấm một dòng để xem món bị ảnh hưởng. Mức đổi cost/phần là DỰ BÁO từ giá nhập mới; giá vốn thật cập nhật khi Inventory tính lại.</div>
                <div className="table-wrap">
                  <table className="tbl keep">
                    <thead><tr><th style={th}>NVL</th><th style={th}>ĐVT</th><th style={th}>Đợt trước</th><th style={th}>Giá trước</th><th style={th}>Đợt cuối</th><th style={th}>Giá cuối</th><th style={th}>Đổi</th><th style={th}>Giá vốn</th><th style={th}>NCC</th></tr></thead>
                    <tbody>
                      {priceRows.slice(0, 300).map((c) => {
                        const isOpen = open === c.item_id
                        const gv = nameCost.get(c.item_id)
                        const imps = isOpen && c.prev ? dishImpacts(impactOf(c.item_id, c.unit, c.last.price - c.prev.price, active), active).sort((a, b) => (b.delta ?? -1e9) - (a.delta ?? -1e9)) : []
                        return [
                          <tr key={c.item_id} onClick={() => setOpen(isOpen ? null : c.item_id)} style={{ cursor: 'pointer' }}>
                            <td style={{ whiteSpace: 'nowrap' }}>{c.item_name} <span className="mem-caption">{c.item_id}</span></td>
                            <td>{c.unit}</td>
                            <td className="num">{c.prev ? vnDate(c.prev.date.slice(0, 10)) : '—'}</td>
                            <td className="num">{price(c.prev?.price)}</td>
                            <td className="num">{vnDate(c.last.date.slice(0, 10))}</td>
                            <td className="num"><b>{price(c.last.price)}</b></td>
                            {pctCell(c.pct)}
                            <td className="num">{price(gv?.byWh.KBTT ?? gv?.avg)}</td>
                            <td style={{ whiteSpace: 'nowrap' }}>{c.last.supplier}</td>
                          </tr>,
                          isOpen && (
                            <tr key={c.item_id + '-x'} className="sub">
                              <td colSpan={9}>
                                {!c.prev ? 'Mới nhập một đợt, chưa có giá để so.' : imps.length === 0 ? 'Không có món nào đang dùng NVL này trong công thức.' : (
                                  <div className="stack" style={{ gap: 4 }}>
                                    <div>{imps.length} món dùng. Dự báo cost / 1 ĐVT món:</div>
                                    {imps.slice(0, 40).map((i) => (
                                      <div key={i.recipe.recipe_id}>
                                        {i.recipe.item_name}{i.recipe.channel ? ` · ${i.recipe.channel}` : ''}: <b>{i.delta == null ? 'chưa quy đổi được đơn vị' : (i.delta >= 0 ? '+' : '') + num(i.delta) + 'đ'}</b>
                                        {i.via.length > 0 && <span> (qua {i.via.join(' → ')})</span>}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </td>
                            </tr>
                          ),
                        ]
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )
          )}

          {tab === 'recipe' && (
            <>
              <div className="mem-caption">Công thức đang dùng trên Inventory, mới tạo lên đầu. Cost là giá vốn Inventory tháng {month.slice(5, 7)} (bình quân các kho có số).</div>
              <div className="table-wrap">
                <table className="tbl keep">
                  <thead><tr><th style={th}>Món</th><th style={th}>Kênh</th><th style={th}>Kho</th><th style={th}>Số NVL</th><th style={th}>Tạo</th><th style={th}>Sửa</th><th style={th}>Cost</th></tr></thead>
                  <tbody>
                    {recRows.map((r) => {
                      const isNew = r.ivt_created_at && Date.now() - +new Date(r.ivt_created_at) < 7 * DAY
                      return (
                        <tr key={r.recipe_id}>
                          <td style={{ whiteSpace: 'nowrap' }}>{r.item_name} <span className="mem-caption">{r.item_id}</span>{isNew && <b style={{ color: 'var(--mem-green)' }}> · mới</b>}</td>
                          <td>{r.channel ?? 'Mọi kênh'}</td>
                          <td>{r.warehouses.map((w) => WAREHOUSES.find((x) => x.id === w)?.name ?? w).join(', ') || '—'}</td>
                          <td className="num">{r.lines.length}</td>
                          <td className="num">{r.ivt_created_at ? vnDate(r.ivt_created_at.slice(0, 10)) : '—'}</td>
                          <td className="num">{r.ivt_updated_at ? vnDate(r.ivt_updated_at.slice(0, 10)) : '—'}</td>
                          <td className="num">{price(nameCost.get(r.item_id)?.avg)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
