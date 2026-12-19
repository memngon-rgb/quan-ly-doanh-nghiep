import { useMemo, useState } from 'react'
import { exportXlsx } from '../../core/excel'
import { money, num } from '../../core/format'
import { IconDownload } from '../../core/icons'
import { isDemo, sb } from '../../core/supabase'
import { Empty, ErrorBox, Loading, PageHead, useAsync } from '../../core/ui'
import { loadItemClasses } from './invData'
import { STOCK_GROUPS, WAREHOUSES, stockGroup } from './invLogic'

interface Row {
  month: string
  warehouse_id: string
  item_id: string
  item_name: string | null
  unit: string | null
  opening_qty: number | null
  opening_value: number | null
  receipt_qty: number | null
  receipt_value: number | null
}

async function load(): Promise<{ month: string; rows: Row[]; classes: Map<string, string> }> {
  if (isDemo) return { month: '', rows: [], classes: new Map() }
  const { data: ms, error } = await sb().from('inv_cost_monthly').select('month').order('month', { ascending: false }).limit(1)
  if (error) throw error
  const month = (ms?.[0]?.month as string) ?? ''
  if (!month) return { month, rows: [], classes: new Map() }
  const rows: Row[] = []
  for (let page = 0; ; page++) {
    const { data, error: e } = await sb().from('inv_cost_monthly')
      .select('month,warehouse_id,item_id,item_name,unit,opening_qty,opening_value,receipt_qty,receipt_value')
      .eq('month', month).not('item_id', 'is', null).range(page * 1000, page * 1000 + 999)
    if (e) throw e
    rows.push(...((data ?? []) as Row[]))
    if ((data?.length ?? 0) < 1000) break
  }
  return { month, rows, classes: await loadItemClasses(month) }
}

const th = { textAlign: 'center' as const }
const qty = (v: number | null | undefined) => (!v ? '—' : Math.abs(v) >= 100 ? num(v) : v.toLocaleString('vi-VN', { maximumFractionDigits: 2 }))

/**
 * Tồn kho theo Inventory: tồn đầu tháng (= tồn cuối tháng trước sau kiểm kê) và nhập trong tháng, từng kho.
 * Đọc từ bảng inv_cost_monthly do skill cập nhật Inventory đẩy lên. Món bán (theo công thức) không có tồn nên không hiện.
 */
export default function Stock({ embedded = false }: { embedded?: boolean } = {}) {
  const d = useAsync(load, [])
  const [wh, setWh] = useState('KBTT')
  const [q, setQ] = useState('')
  const [grp, setGrp] = useState<string>('')
  const month = d.data?.month ?? ''
  const whRows = useMemo(
    () => (d.data?.rows ?? [])
      .filter((r) => r.warehouse_id === wh && ((r.opening_qty ?? 0) !== 0 || (r.receipt_qty ?? 0) !== 0))
      .map((r) => ({ ...r, group: stockGroup(r.item_id, d.data!.classes) })),
    [d.data, wh],
  )
  const groups = STOCK_GROUPS.map((g) => {
    const rs = whRows.filter((r) => r.group === g.id)
    return { ...g, n: rs.length, open: rs.reduce((s, r) => s + Number(r.opening_value ?? 0), 0) }
  }).filter((g) => g.n)
  const rows = useMemo(
    () => whRows
      .filter((r) => !grp || r.group === grp)
      .filter((r) => !q || `${r.item_name} ${r.item_id}`.toLowerCase().includes(q.trim().toLowerCase()))
      .sort((a, b) => Number(b.opening_value ?? 0) - Number(a.opening_value ?? 0)),
    [whRows, grp, q],
  )
  const tot = rows.reduce((a, r) => ({ open: a.open + Number(r.opening_value ?? 0), rec: a.rec + Number(r.receipt_value ?? 0) }), { open: 0, rec: 0 })
  const ml = month ? `${month.slice(5, 7)}/${month.slice(0, 4)}` : ''

  async function exportFile() {
    await exportXlsx(`ton-kho-${wh}-${month}`, ['Mã', 'Tên', 'Nhóm', 'ĐVT', 'SL tồn đầu', 'Giá trị tồn đầu', 'SL nhập', 'Giá trị nhập'],
      rows.map((r) => [r.item_id, r.item_name ?? '', STOCK_GROUPS.find((g) => g.id === r.group)?.name ?? '', r.unit ?? '', Number(r.opening_qty ?? 0), Number(r.opening_value ?? 0), Number(r.receipt_qty ?? 0), Number(r.receipt_value ?? 0)]))
  }

  return (
    <div className="stack">
      {!embedded && <PageHead
        title="Tồn kho"
        sub="Theo iPOS Inventory: tồn đầu tháng (tồn cuối tháng trước sau kiểm kê) và hàng nhập trong tháng, từng kho. Cập nhật mỗi lần chạy skill cập nhật Inventory."
        right={<button className="mem-btn" onClick={() => void exportFile()} disabled={!rows.length}><IconDownload /> Xuất Excel</button>}
      />}
      {embedded && <div className="row" style={{ justifyContent: 'flex-end' }}><button className="mem-btn" onClick={() => void exportFile()} disabled={!rows.length}><IconDownload /> Xuất Excel tồn kho</button></div>}
      {d.loading ? <Loading /> : d.error ? <ErrorBox error={d.error} retry={d.reload} /> : !month ? (
        <Empty title="Chưa có dữ liệu Inventory" hint="Chạy skill cập nhật Inventory trên máy Mac." />
      ) : (
        <div className="mem-card stack">
          <div className="row">
            <div className="seg" role="tablist" aria-label="Kho">
              {WAREHOUSES.map((w) => <button key={w.id} className={wh === w.id ? 'on' : ''} onClick={() => setWh(w.id)}>{w.name}</button>)}
            </div>
          </div>
          <div className="mem-grid-4">
            <div><div className="mem-caption">Giá trị tồn đầu {ml}{grp ? ` · ${groups.find((g) => g.id === grp)?.name ?? ''}` : ''}</div><div className="mem-kpi">{money(tot.open)}</div></div>
            <div><div className="mem-caption">Nhập trong tháng</div><div className="mem-kpi">{money(tot.rec)}</div></div>
            <div><div className="mem-caption">Số mặt hàng</div><div className="mem-kpi">{num(rows.length)}</div></div>
          </div>
          <div className="row">
            <div className="seg" role="tablist" aria-label="Nhóm hàng" style={{ flexWrap: 'wrap' }}>
              <button className={grp === '' ? 'on' : ''} onClick={() => setGrp('')}>Tất cả</button>
              {groups.map((g) => <button key={g.id} className={grp === g.id ? 'on' : ''} style={{ whiteSpace: 'nowrap' }} onClick={() => setGrp(g.id)}>{g.name} <span className="mem-caption">{money(g.open)}</span></button>)}
            </div>
            <input className="input" style={{ width: 220 }} placeholder="Tìm tên hoặc mã" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm" />
          </div>
          {rows.length === 0 ? <Empty title="Kho này không có tồn hay hàng nhập trong tháng" /> : (
            <div className="table-wrap">
              <table className="tbl keep">
                <thead><tr><th style={th}>Hàng hoá</th><th style={th}>ĐVT</th><th style={th}>SL tồn đầu</th><th style={th}>Giá trị tồn đầu</th><th style={th}>SL nhập</th><th style={th}>Giá trị nhập</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.item_id}>
                      <td style={{ whiteSpace: 'nowrap' }}>{r.item_name} <span className="mem-caption">{r.item_id}</span></td>
                      <td>{r.unit}</td>
                      <td className="num">{qty(r.opening_qty)}</td>
                      <td className="num">{r.opening_value ? num(r.opening_value) : '—'}</td>
                      <td className="num">{qty(r.receipt_qty)}</td>
                      <td className="num">{r.receipt_value ? num(r.receipt_value) : '—'}</td>
                    </tr>
                  ))}
                  <tr className="total"><td><b>Tổng</b></td><td /><td /><td className="num"><b>{num(tot.open)}</b></td><td /><td className="num"><b>{num(tot.rec)}</b></td></tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
