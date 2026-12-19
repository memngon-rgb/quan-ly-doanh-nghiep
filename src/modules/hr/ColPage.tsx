import { useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '../../core/auth'
import { isDemo } from '../../core/supabase'
import { monthLabel, money, num, pct, short } from '../../core/format'
import { Empty, ErrorBox, Loading, Modal, PageHead, errText, useAsync, useToast } from '../../core/ui'
import { colLocalOnly, deleteCol, listCol, saveCol } from './api'
import { TARGET_HI, TARGET_LO, computeCol, parseSnapshot, type ColRow } from './logic'

const dash = (v: number | null | undefined, f: (n: number) => string = num) => (v == null ? '—' : f(v))
const hrs = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('vi-VN', { maximumFractionDigits: 2 }))
const Tag = ({ kind, children }: { kind: 'warning' | 'danger' | 'success' | 'neutral'; children: ReactNode }) => <span className={`mem-tag mem-tag-${kind}`} style={{ marginLeft: 6 }}>{children}</span>

/** Nhân sự · COL: chi phí lương theo tháng, tính lại từ số của file gốc trên Drive, kèm kiểm tra chỗ thiếu và lệch. */
export default function ColPage() {
  const { can } = useAuth()
  const canEdit = can('hr.edit')
  const toast = useToast()
  const d = useAsync(listCol, [])
  const [sel, setSel] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)

  const rows = d.data ?? []
  const row = rows.find((r) => r.month === sel) ?? rows[0]
  const r = useMemo(() => (row ? computeCol(row.data) : null), [row])

  const remove = async () => {
    if (!row || !window.confirm(`Xóa số COL ${monthLabel(row.month).toLowerCase()}?`)) return
    try { await deleteCol(row.month); setSel(null); d.reload(); toast('Đã xóa') } catch (e) { toast(errText(e), true) }
  }

  return (
    <div className="stack">
      <PageHead title="COL chi phí lương"
        sub="COL = Tổng lương (gross) + BH công ty nộp + trích tháng 13 + chi phí ngoài HRM. Số lấy từ file gốc MEM_COL_chi-phi-luong_HRM.md trên Drive, web tính lại và chỉ ra chỗ thiếu hoặc lệch."
        controls={rows.length > 1 ? (
          <div className="chip-row">{rows.map((x) => <button key={x.month} className={`chip ${x.month === row?.month ? 'on' : ''}`} onClick={() => setSel(x.month)}>{monthLabel(x.month)}</button>)}</div>
        ) : undefined}
        right={canEdit ? <>
          {row && <button className="mem-btn mem-btn-sm" onClick={remove}>Xóa tháng</button>}
          <button className="mem-btn mem-btn-sm mem-btn-primary" onClick={() => setImporting(true)}>Nhập số tháng</button>
        </> : undefined} />

      {d.data && colLocalOnly && !isDemo && <div className="alert warn"><div><div className="t">Số COL đang lưu tạm trong trình duyệt này</div>Supabase chưa có bảng hr_col_snapshots. Chạy file supabase/migrations/0048_hr_col.sql trong SQL Editor để lưu chung cho mọi máy, rồi nhập lại số.</div></div>}
      {d.loading && !d.data ? <Loading /> : d.error ? <ErrorBox error={d.error} retry={d.reload} /> : !row || !r ? (
        <Empty title="Chưa có số COL tháng nào"
          hint="Mở file MEM_COL_chi-phi-luong_HRM.md trên Drive (MỀM — DATA HUB › 03_NHAN_SU_HRM), chép cả file hoặc khối JSON ở mục “Số tháng dạng máy đọc”, rồi dán vào đây."
          action={canEdit ? <button className="mem-btn mem-btn-primary" onClick={() => setImporting(true)}>Nhập số tháng</button> : undefined} />
      ) : <ColView row={row} r={r} />}

      {importing && <ImportModal existing={rows.map((x) => x.month)} onClose={() => setImporting(false)} onSaved={(m) => { setImporting(false); setSel(m); d.reload() }} />}
    </div>
  )
}

function ColView({ row, r }: { row: ColRow; r: ReturnType<typeof computeCol> }) {
  const card = (label: string, value: string, sub?: ReactNode, color?: string) => (
    <div className="mem-card"><div className="mem-caption">{label}</div><div className="mem-kpi" style={color ? { color } : undefined}>{value}</div>{sub && <div className="mem-caption">{sub}</div>}</div>
  )
  const pctColor = r.pctCol == null ? undefined : r.pctCol <= TARGET_HI ? 'var(--mem-green)' : 'var(--mem-danger)'
  const partial = r.missing.length > 0
  const line = (label: string, v: number | null, note?: string) => (
    <tr><td>{label}{note && <div className="mem-caption">{note}</div>}</td><td className="num">{v == null ? <span className="mem-tag mem-tag-warning">Chưa có số</span> : money(v)}</td></tr>
  )

  return (
    <>
      <div className="mem-caption">
        Kỳ <b>{monthLabel(row.month)}</b>{row.data.nguon ? <> · Nguồn: {row.data.nguon}</> : null}{row.updated_at ? <> · Nhập lúc {new Date(row.updated_at).toLocaleString('vi-VN')}</> : null}
      </div>

      <div className="mem-grid-4">
        {card(partial ? 'COL (chưa đủ dòng)' : 'COL', money(r.col), `Tổng lương ${short(r.gross)} + BH công ty ${r.bh == null ? '—' : short(r.bh)}`)}
        {card('% COL / doanh thu', dash(r.pctCol, pct), `Mục tiêu ${pct(TARGET_LO)}–${pct(TARGET_HI)}${r.pctGross != null ? ` · Riêng tổng lương ${pct(r.pctGross)}` : ''}`, pctColor)}
        {card(r.overTarget != null && r.overTarget > 0 ? 'Vượt mức trần 12%' : 'Còn dưới mức trần 12%', dash(r.overTarget == null ? null : Math.abs(r.overTarget), money),
          r.revenue != null ? `Trần 12% của doanh thu ${short(r.revenue)} = ${short(TARGET_HI * r.revenue)}` : 'Chưa có doanh thu', r.overTarget != null && r.overTarget > 0 ? 'var(--mem-danger)' : undefined)}
        {card('Chi phí một giờ', dash(r.perHour, money), r.hours != null ? `COL ÷ ${hrs(r.hours)} giờ tính lương` : undefined)}
      </div>

      {partial && <div className="alert warn"><div><div className="t">COL đang thấp hơn thực tế</div>Chưa có số: {r.missing.join('; ')}. Khi file gốc có thêm <code>thang_13</code> hoặc <code>ngoai_hrm</code> trong phần <code>cong_ty</code>, nhập lại tháng này để cộng vào.</div></div>}

      <div className="mem-grid-2">
        <div className="mem-card stack">
          <div className="section-title">Công thức COL · {monthLabel(row.month)}</div>
          <div className="table-wrap"><table className="tbl"><tbody>
            {line('Tổng lương (gross)', r.gross, 'Lương theo giờ (gồm tăng ca, hệ số lễ) + phụ cấp + phiếu cộng + thưởng + KPI − phạt − phiếu trừ')}
            {line('BH công ty nộp', r.bh, '21,5% × lương đóng BH, lấy từ báo cáo Chi phí bảo hiểm')}
            {line('Trích trước tháng 13 / thưởng Tết', r.t13, 'Chia đều 12 tháng')}
            {line('Chi phí ngoài HRM', r.other, 'Cơm nhân viên, đồng phục, tuyển dụng, đào tạo')}
            <tr style={{ fontWeight: 800 }}><td>COL</td><td className="num">{money(r.col)}</td></tr>
            <tr><td>Doanh thu FABi cùng kỳ</td><td className="num">{dash(r.revenue, money)}</td></tr>
            <tr style={{ fontWeight: 800 }}><td>% COL / doanh thu</td><td className="num" style={{ color: pctColor }}>{dash(r.pctCol, pct)}</td></tr>
          </tbody></table></div>
          <div className="mem-caption">Không cộng BH nhân viên nộp, thuế TNCN, giữ lương, ứng lương: đó là khoản trừ vào thực nhận, không phải chi phí thêm của công ty.</div>
        </div>

        <div className="mem-card stack">
          <div className="section-title">Theo khối</div>
          <div className="table-wrap"><table className="tbl hc">
            <thead><tr><th>Khối</th><th className="num">Người</th><th className="num">Giờ</th><th className="num">COL</th><th className="num">Tỉ trọng</th><th className="num">% DT</th></tr></thead>
            <tbody>{r.groups.map((g) => (
              <tr key={g.group}><td><b>{g.group}</b></td><td className="num">{num(g.people)}</td><td className="num">{hrs(g.hours)}</td><td className="num">{money(g.col)}</td>
                <td className="num">{pct(g.col / r.groups.reduce((a, x) => a + x.col, 0))}</td><td className="num">{r.revenue ? pct(g.col / r.revenue) : '—'}</td></tr>
            ))}</tbody>
          </table></div>
          <div className="mem-caption">Khối theo bộ phận: Bếp trung tâm → Bếp tổng; Kế toán, MKT - Media, Vận hành BO → Văn phòng; Vận hành → Cửa hàng (gồm cả người Vận hành chấm công ở Văn phòng + Bếp tổng, việc này chưa chốt).</div>
        </div>
      </div>

      {r.depts.length > 0 && (
        <div className="mem-card stack">
          <div className="section-title">Theo bộ phận (toàn công ty)</div>
          <div className="table-wrap"><table className="tbl hc">
            <thead><tr><th>Bộ phận</th><th>Khối</th><th className="num">Người</th><th className="num">Giờ</th><th className="num">Tổng lương</th><th className="num">BH công ty</th><th className="num">COL</th><th className="num">COL / giờ</th><th className="num">Tỉ trọng</th></tr></thead>
            <tbody>
              {r.depts.map((x) => (
                <tr key={x.name}>
                  <td><b>{x.name}</b>{x.derived && <Tag kind="warning">Có số suy ra</Tag>}{x.hint && <div className="mem-caption">{x.hint}</div>}</td>
                  <td>{x.group}</td><td className="num">{dash(x.people)}</td><td className="num">{hrs(x.hours)}</td>
                  <td className="num">{money(x.gross)}</td><td className="num">{dash(x.bh, money)}</td><td className="num"><b>{money(x.col)}</b></td>
                  <td className="num">{dash(x.perHour, money)}</td><td className="num">{dash(x.share, pct)}</td>
                </tr>
              ))}
              <tr style={{ fontWeight: 800 }}><td>Tổng</td><td /><td className="num">{num(r.depts.reduce((a, x) => a + (x.people ?? 0), 0))}</td>
                <td className="num">{hrs(r.depts.reduce((a, x) => a + (x.hours ?? 0), 0))}</td><td className="num">{money(r.depts.reduce((a, x) => a + x.gross, 0))}</td>
                <td className="num">{money(r.depts.reduce((a, x) => a + (x.bh ?? 0), 0))}</td><td className="num">{money(r.depts.reduce((a, x) => a + x.col, 0))}</td><td /><td /></tr>
            </tbody>
          </table></div>
          <div className="mem-caption">COL / giờ = (tổng lương + BH công ty) ÷ giờ tính lương. Bộ phận làm rất ít giờ (Vận hành BO 8 giờ) cho số mỗi giờ không đại diện.</div>
        </div>
      )}

      {r.branches.length > 0 && (
        <div className="mem-card stack">
          <div className="section-title">Theo chi nhánh (tổng lương, chưa cộng BH)</div>
          <div className="table-wrap"><table className="tbl hc">
            <thead><tr><th>Chi nhánh</th><th className="num">Giờ</th><th className="num">Giờ tăng ca</th><th className="num">Tổng lương</th><th className="num">Doanh thu</th><th className="num">% lương / DT</th></tr></thead>
            <tbody>{r.branches.map((b) => (
              <tr key={b.name} style={b.tracked ? undefined : { opacity: 0.7 }}>
                <td><b>{b.name}</b>{b.derived && <Tag kind="warning">Số suy ra</Tag>}{!b.tracked && <Tag kind="neutral">Không theo dõi riêng</Tag>}</td>
                <td className="num">{hrs(b.hours)}</td><td className="num">{hrs(b.otHours)}{b.hours && b.otHours ? <div className="mem-caption">{pct(b.otHours / b.hours)} giờ</div> : null}</td>
                <td className="num">{money(b.gross)}</td><td className="num">{dash(b.revenue, money)}</td>
                <td className="num" style={{ color: b.pct == null ? undefined : b.pct <= TARGET_HI ? 'var(--mem-green)' : 'var(--mem-danger)' }}>{dash(b.pct, pct)}</td>
              </tr>
            ))}</tbody>
          </table></div>
          <div className="mem-caption">“CỬU LONG.” (có dấu chấm) trong HRM là Nguyễn Trãi cũ: không theo dõi riêng nhưng chi phí vẫn nằm trong tổng công ty. Bảng theo chi nhánh của HRM hiện lương trước phiếu trừ tiền.</div>
        </div>
      )}

      <div className="mem-card stack">
        <div className="section-title">Kiểm tra số liệu</div>
        {r.checks.map((c, i) => (
          <div key={i} className={`alert ${c.level === 'ok' ? 'good' : c.level === 'bad' ? 'bad' : 'warn'}`}><div>{c.level === 'ok' ? '✓ ' : c.level === 'bad' ? '✕ ' : '! '}{c.text}</div></div>
        ))}
      </div>
    </>
  )
}

function ImportModal({ existing, onClose, onSaved }: { existing: string[]; onClose: () => void; onSaved: (month: string) => void }) {
  const toast = useToast()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const p = useMemo(() => (text.trim() ? parseSnapshot(text) : null), [text])
  const preview = useMemo(() => (p?.snap ? computeCol(p.snap) : null), [p])
  const overwrite = !!p?.snap && existing.includes(p.snap.ky)

  const save = async () => {
    if (!p?.snap) return
    setBusy(true)
    try { await saveCol(p.snap); toast(`Đã lưu COL ${monthLabel(p.snap.ky).toLowerCase()}`); onSaved(p.snap.ky) } catch (e) { toast(errText(e), true) } finally { setBusy(false) }
  }

  return (
    <Modal title="Nhập số COL một tháng" onClose={onClose} wide>
      <div className="stack">
        <div className="mem-caption">Dán cả nội dung file MEM_COL_chi-phi-luong_HRM.md (web tự lấy khối JSON có trường <code>ky</code>), hoặc chỉ dán khối JSON đó. Nhập lại cùng tháng sẽ thay số cũ.</div>
        <textarea className="input" rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder={'{\n  "ky": "2026-11",\n  "cong_ty": { "tong_luong_gross": ..., "bh_cong_ty_nop": ..., "doanh_thu": ... },\n  "theo_bo_phan": [...],\n  "theo_chi_nhanh": [...]\n}'} style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12 }} />
        {p?.error && <div className="alert bad"><div>{p.error}</div></div>}
        {p?.snap && preview && (
          <div className="alert good"><div>
            <div className="t">{monthLabel(p.snap.ky)}{overwrite ? ' · sẽ thay số đã có' : ''}</div>
            COL {money(preview.col)} · % doanh thu {dash(preview.pctCol, pct)} · {p.snap.theo_bo_phan?.length ?? 0} bộ phận, {p.snap.theo_chi_nhanh?.length ?? 0} chi nhánh · {preview.checks.filter((c) => c.level !== 'ok').length} điểm cần xem
          </div></div>
        )}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="mem-btn" onClick={onClose}>Hủy</button>
          <button className="mem-btn mem-btn-primary" disabled={!p?.snap || busy} onClick={save}>{busy ? 'Đang lưu…' : overwrite ? 'Thay số tháng này' : 'Lưu'}</button>
        </div>
      </div>
    </Modal>
  )
}
