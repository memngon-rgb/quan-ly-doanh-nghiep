import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../../core/auth'
import { MonthNav } from '../../core/DateRange'
import type { Range } from '../../core/DateRange'
import { monthLabel, monthRange, money, num, thisMonth, vnDate } from '../../core/format'
import { compressImage } from '../../core/image'
import { Empty, ErrorBox, Loading, Modal, MoneyInput, errText, useAsync, useToast } from '../../core/ui'
import { deleteActual, listActuals, listPayments, listTx, receiptUrl, saveActual, uploadReceipt } from './api'
import { ENTRY_SRC, SRC_LABEL, expectedPos, type Src } from './reconLogic'
import type { Actual } from './types'

/** DT kế toán: tiền thực về (sao kê; tiền mặt = số đã bàn giao). Chưa tách theo chi nhánh nên tạm hiện gạch. */
const diffText = (d: number) => (d > 0 ? `Thiếu ${num(d)}đ` : d < 0 ? `Dư ${num(-d)}đ` : 'Khớp')
const diffTone = (d: number) => (d > 0 ? 'neg' : d < 0 ? 'over' : '')
const acctText = (v: number | null) => (v === null ? '—' : money(v))
const STATUS_LABEL = { none: 'Chưa giải trình', explained: 'Đã giải trình', approved: 'Kế toán đã duyệt' } as const

/** Danh sách thực thu (tự cộng từ Sổ thu ngân hoặc số cũ nhập tay) (kèm ảnh app, giải trình) và truy thu của kế toán. */
export function ActualsPanel({ range, branchId, onRange }: { range: Range; branchId: string; onRange?: (r: Range) => void }) {
  const { branches, can } = useAuth()
  const toast = useToast()
  // Phần tổng luôn theo một tháng (có nút chuyển tháng); phần chi tiết từng ngày theo khoảng ngày riêng.
  const [ym, setYm] = useState(thisMonth())
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [openAll, setOpenAll] = useState(false)
  const mr = monthRange(ym)
  const sumRange = onRange ? { from: mr.from, to: mr.to } : range
  const loadFrom = onRange ? sumRange.from : range.from
  const loadTo = onRange ? sumRange.to : range.to
  const acts = useAsync(() => listActuals(branchId, loadFrom, loadTo), [branchId, loadFrom, loadTo])
  const pays = useAsync(() => listPayments(branchId, loadFrom, loadTo), [branchId, loadFrom, loadTo])
  const tx = useAsync(() => listTx(branchId, loadFrom, loadTo), [branchId, loadFrom, loadTo])
  const [editing, setEditing] = useState<Actual | 'new' | null>(null)
  const [limit, setLimit] = useState(150)
  const name = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches])
  const canEdit = can('finance.edit')
  const [tab, setTab] = useState('')
  const stores = useMemo(() => branches.filter((b) => b.name.trim().toUpperCase() !== 'CÔNG TY'), [branches])
  const storeName = (n: string) => n.replace(/^.*\bCN\s+/i, '')

  const allRows = useMemo(() => {
    return (acts.data ?? []).map((a) => {
      const pos = expectedPos(pays.data ?? [], tx.data ?? [], a.branch_id, a.source as Src, a.date_from, a.date_to)
      const diff = pos - a.amount
      return { a, pos, diff, short: diff > 0, off: diff !== 0 }
    }).sort((x, y) => (x.a.date_from < y.a.date_from ? 1 : -1))
  }, [acts.data, pays.data, tx.data])
  const curId = branchId || tab || stores[0]?.id || ''
  const rows = useMemo(() => allRows.filter((r) => r.a.branch_id === curId), [allRows, curId])
  const inR = (r: { a: Actual }, x: Range) => r.a.date_from >= x.from && r.a.date_from <= x.to
  const monthRows = useMemo(() => rows.filter((r) => inR(r, sumRange)), [rows, sumRange.from, sumRange.to])
  const detailRange = onRange ? sumRange : range
  const detailRows = useMemo(() => rows.filter((r) => inR(r, detailRange)), [rows, detailRange.from, detailRange.to])
  const [onlyIssues, setOnlyIssues] = useState(false)
  /** Truy thu đề xuất theo ngày: cộng lệch mọi nguồn (thiếu nguồn này, dư nguồn kia thì bù), bỏ dòng đã duyệt giải trình. */
  const dayDue = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of rows) if (r.a.explain_status !== 'approved') m.set(r.a.date_from, (m.get(r.a.date_from) ?? 0) + r.diff)
    return m
  }, [rows])
  /** Thiếu dưới 1.000đ (làm tròn, ước tính phí Grab) không tính truy thu */
  const dueOf = (date: string) => { const v = dayDue.get(date) ?? 0; return v >= 1000 ? v : 0 }
  const bySrc = useMemo(() => {
    const m = new Map<string, { src: string; pos: number; amount: number; recovery: number; offN: number; n: number }>()
    for (const r of monthRows) {
      const c = m.get(r.a.source) ?? { src: r.a.source, pos: 0, amount: 0, recovery: 0, offN: 0, n: 0 }
      c.pos += r.pos; c.amount += r.a.amount; c.recovery += r.a.recovery; c.n++; if (r.off) c.offN++
      m.set(r.a.source, c)
    }
    return [...m.values()].sort((x, y) => y.pos - x.pos)
  }, [monthRows])
  const days = useMemo(() => {
    const vis = detailRows.filter((r) => !onlyIssues || r.off || r.a.recovery > 0 || (r.a.explain && r.a.explain_status !== 'approved'))
    const map = new Map<string, typeof rows>()
    for (const r of vis.slice(0, limit)) map.set(r.a.date_from, [...(map.get(r.a.date_from) ?? []), r])
    const wd = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
    return [...map.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([date, items0]) => ({
      date, items: [...items0].sort((p, q) => ENTRY_SRC.indexOf(p.a.source as Src) - ENTRY_SRC.indexOf(q.a.source as Src)), label: `${wd[new Date(`${date}T00:00:00`).getDay()]}, ${vnDate(date)}`,
      pos: items0.reduce((t, r) => t + r.pos, 0), amount: items0.reduce((t, r) => t + r.a.amount, 0), offN: items0.filter((r) => r.off).length,
      due: dueOf(date),
    }))
  }, [detailRows, onlyIssues, limit, dayDue])
  const sum = useMemo(() => ({
    pos: monthRows.reduce((t, r) => t + r.pos, 0), amount: monthRows.reduce((t, r) => t + r.a.amount, 0),
    recovery: monthRows.reduce((t, r) => t + r.a.recovery, 0), offN: monthRows.filter((r) => r.off).length,
    due: [...new Set(monthRows.map((r) => r.a.date_from))].reduce((t, d) => t + dueOf(d), 0),
  }), [monthRows, dayDue])

  async function openPhoto(path: string) {
    try { window.open(await receiptUrl(path), '_blank', 'noopener') } catch (e) { toast(errText(e), true) }
  }
  async function remove(a: Actual) {
    if (!confirm('Xóa doanh thu thực tế này?')) return
    try { await deleteActual(a.id); toast('Đã xóa'); acts.reload() } catch (e) { toast(errText(e), true) }
  }
  async function approve(a: Actual) {
    try { await saveActual({ ...a, explain_status: 'approved' }); toast('Đã duyệt giải trình'); acts.reload() } catch (e) { toast(errText(e), true) }
  }

  const loading = acts.loading || pays.loading || tx.loading
  const error = acts.error ?? pays.error ?? tx.error

  return (
    <div className="stack">
      <div className="mem-caption">DT CH lấy từ Sổ thu ngân (cộng các ca trong ngày), so với DT POS, trước khi công ty trừ nợ và quảng cáo.</div>
      {!branchId && stores.length > 1 && (
        <div className="seg" role="tablist" aria-label="Cửa hàng" style={{ flexWrap: 'wrap', alignSelf: 'flex-start' }}>
          {stores.map((b) => {
            const n = allRows.filter((r) => r.a.branch_id === b.id && inR(r, sumRange)).length
            return <button key={b.id} role="tab" aria-selected={b.id === curId} className={b.id === curId ? 'on' : ''} onClick={() => { setTab(b.id); setLimit(150) }}>{storeName(b.name)} ({n})</button>
          })}
        </div>
      )}
      {onRange && (
        <div className="row" style={{ alignItems: 'center' }}>
          <MonthNav value={ym} onChange={(v) => { setYm(v); setOpen(new Set()) }} />
        </div>
      )}
      {!loading && !error && monthRows.length > 0 && (
        <div className="mem-grid-4">
          <div className="mem-card"><div className="mem-caption">DT POS</div><div className="mem-kpi">{money(sum.pos)}</div></div>
          <div className="mem-card"><div className="mem-caption">DT CH</div><div className="mem-kpi">{money(sum.amount)}</div></div>
          <div className="mem-card"><div className="mem-caption">DT kế toán</div><div className="mem-kpi">{acctText(null)}</div></div>
          <div className="mem-card"><div className="mem-caption">Truy thu</div><div className="mem-kpi">{money(sum.due)}</div>{sum.recovery > 0 && <div className="mem-caption">Kế toán đã ghi {money(sum.recovery)}</div>}</div>
        </div>
      )}
      {loading ? <Loading /> : error ? <ErrorBox error={error} retry={() => { acts.reload(); pays.reload(); tx.reload() }} /> : monthRows.length === 0 && detailRows.length === 0 ? (
        <Empty title={`Chưa có số đối soát nào của ${name.get(curId) ? storeName(name.get(curId) as string) : 'cửa hàng này'} trong kỳ này`} hint="Số sẽ tự hiện khi thu ngân chốt ca trong Sổ thu ngân." />
      ) : (
        <div className="stack">
          <div className="mem-card" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="day-head"><b>{onRange ? `Tổng ${monthLabel(ym).toLowerCase()} theo nguồn tiền` : 'Tổng cả kỳ theo nguồn tiền'}</b><span className="mem-caption">{vnDate(sumRange.from)} → {vnDate(sumRange.to)}</span></div>
            <div className="table-wrap"><table className="tbl hc">
              <thead><tr><th>Nguồn</th><th className="num">DT POS</th><th className="num">DT CH</th><th className="num">Lệch CH</th><th className="num">DT kế toán</th><th className="num">Lệch KT</th><th className="num">Số dòng lệch</th></tr></thead>
              <tbody>{bySrc.map((c) => (
                <tr key={c.src}>
                  <td><b>{SRC_LABEL[c.src as Src] ?? c.src}</b></td><td className="num">{money(c.pos)}</td><td className="num">{money(c.amount)}</td>
                  <td className={`num ${diffTone(c.pos - c.amount)}`}><b>{diffText(c.pos - c.amount)}</b></td>
                  <td className="num">{acctText(null)}</td><td className="num">{acctText(null)}</td>
                  <td className="num">{c.offN || '—'}</td>
                </tr>
              ))}</tbody>
              <tfoot><tr>
                <td><b>Cả tháng</b></td><td className="num"><b>{money(sum.pos)}</b></td><td className="num"><b>{money(sum.amount)}</b></td>
                <td className={`num ${diffTone(sum.pos - sum.amount)}`}><b>{diffText(sum.pos - sum.amount)}</b></td>
                <td className="num">{acctText(null)}</td><td className="num">{acctText(null)}</td>
                <td className="num">{sum.offN || '—'}</td>
              </tr></tfoot>
            </table></div>
          </div>
          <div className="spread" style={{ marginTop: 8 }}>
            <div className="section-title" style={{ margin: 0 }}>Chi tiết từng ngày</div>
            <div className="row">
              <label className="row" style={{ cursor: 'pointer' }}><input type="checkbox" checked={onlyIssues} onChange={(e) => setOnlyIssues(e.target.checked)} /> Chỉ ngày cần xử lý</label>
              <button className="mem-btn mem-btn-sm" onClick={() => { setOpenAll(!openAll); setOpen(new Set()) }}>{openAll ? 'Thu gọn hết' : 'Mở hết'}</button>
            </div>
          </div>
          {days.length === 0 && <Empty title="Không có ngày nào cần xử lý" hint="Bỏ tick “Chỉ ngày cần xử lý” để xem đủ cả tháng." />}
          {days.map((d) => {
            const isOpen = openAll ? !open.has(d.date) : open.has(d.date)
            const toggle = () => { const n = new Set(open); if (n.has(d.date)) n.delete(d.date); else n.add(d.date); setOpen(n) }
            return (
              <div key={d.date} className="day-card">
                <button type="button" className="day-head day-toggle" aria-expanded={isOpen} onClick={toggle}>
                  <span className="day-src">{isOpen ? '▾' : '▸'} {d.label}</span>
                  <span className="day-sum">
                    <span className="ds"><span className="cap">DT POS</span><b>{money(d.pos)}</b></span>
                    <span className="ds"><span className="cap">DT CH</span><b>{money(d.amount)}</b></span>
                    <span className={`ds ds-diff day-diff ${diffTone(d.pos - d.amount)}`}>{diffText(d.pos - d.amount)}</span>
                    <span className="ds ds-kt"><span className="cap">DT kế toán</span>{acctText(null)}</span>
                    <span className="ds ds-tag">
                      {d.due > 0 ? <span className="mem-tag mem-tag-danger">Truy thu {money(d.due)}</span> : d.offN > 0 ? <span className="mem-tag mem-tag-warning">{d.offN} dòng lệch</span> : <span className="mem-tag mem-tag-success">Khớp hết</span>}
                    </span>
                  </span>
                </button>
                {isOpen && (
                  <div className="day-grid day-cols" aria-hidden="true">
                    <span>Nguồn</span><span>DT POS</span><span>DT CH</span><span>Lệch CH</span><span>DT kế toán</span><span>Lệch KT</span><span />
                  </div>
                )}
                {isOpen && d.items.map(({ a, pos, diff, short, off }) => {
                  const over = diff < 0
                  const needs = off || a.explain || a.recovery > 0
                  return (
                    <div key={a.id} className={`day-row ${short ? 'bad' : ''}`}>
                      <div className="day-main day-grid">
                        <span className="day-src">{SRC_LABEL[a.source as Src] ?? a.source}{a.date_from !== a.date_to && <span className="mem-caption"> · {vnDate(a.date_from)} → {vnDate(a.date_to)}</span>}</span>
                        <span className="num day-n c-pos"><span className="cap">DT POS</span> {money(pos)}</span>
                        <span className="num day-n c-ch"><span className="cap">DT CH</span> <b>{money(a.amount)}</b></span>
                        <span className={`day-diff c-d1 ${short ? 'neg' : over ? 'pos' : ''}`}>{diffText(diff)}</span>
                        <span className="num day-n c-kt"><span className="cap">DT kế toán</span> {acctText(null)}</span>
                        <span className="day-diff c-d2">{acctText(null)}</span>
                        <span className="day-act">
                          {a.photo_path && <button className="mem-btn mem-btn-sm" onClick={() => void openPhoto(a.photo_path!)}>Ảnh</button>}
                          <button className="mem-btn mem-btn-sm" onClick={() => setEditing(a)}>Sửa</button>
                          {canEdit && a.explain_status === 'explained' && <button className="mem-btn mem-btn-sm" onClick={() => void approve(a)}>Duyệt</button>}
                          {can('finance.delete') && <button className="mem-btn mem-btn-sm mem-btn-danger" onClick={() => void remove(a)}>Xóa</button>}
                        </span>
                      </div>
                      {needs && (
                        <div className="day-note">
                          <span className={`mem-tag ${a.explain_status === 'approved' ? 'mem-tag-success' : a.explain_status === 'explained' ? 'mem-tag-neutral' : 'mem-tag-warning'}`}>{STATUS_LABEL[a.explain_status]}</span>
                          {a.explain && <span>{a.explain}</span>}
                          {a.recovery > 0 && <span className="mem-tag mem-tag-danger">Truy thu {money(a.recovery)} · {a.recovery_status === 'collected' ? 'đã thu' : 'chưa thu'}</span>}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
      )}
      {detailRows.length > limit && <div className="spread mem-caption"><span>Hiển thị {limit} / {detailRows.length}</span><button className="mem-btn mem-btn-sm" onClick={() => setLimit(limit + 150)}>Xem thêm</button></div>}
      {editing && <ActualForm actual={editing === 'new' ? null : editing} defaultBranch={branchId} range={range} onClose={() => setEditing(null)} onSaved={() => { acts.reload(); pays.reload(); tx.reload() }} />}
    </div>
  )
}

function ActualForm({ actual, defaultBranch, range, onClose, onSaved }: { actual: Actual | null; defaultBranch: string; range: Range; onClose: () => void; onSaved: () => void }) {
  const { branches, can } = useAuth()
  const toast = useToast()
  const canEdit = can('finance.edit')
  const [branch, setBranch] = useState(actual?.branch_id ?? (defaultBranch || branches.find((b) => b.name.trim().toUpperCase() !== 'CÔNG TY')?.id || ''))
  const [source, setSource] = useState<string>(actual?.source ?? 'grab')
  const [from, setFrom] = useState(actual?.date_from ?? range.to)
  const [to, setTo] = useState(actual?.date_to ?? range.to)
  const [amount, setAmount] = useState(actual?.amount ?? 0)
  const [explain, setExplain] = useState(actual?.explain ?? '')
  const [status, setStatus] = useState<Actual['explain_status']>(actual?.explain_status ?? 'none')
  const [recovery, setRecovery] = useState(actual?.recovery ?? 0)
  const [recStatus, setRecStatus] = useState<Actual['recovery_status']>(actual?.recovery_status ?? 'pending')
  const [file, setFile] = useState<File | null>(null)
  const [pos, setPos] = useState<number | null>(null)
  const [known, setKnown] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    let alive = true
    if (!branch || !from || !to || from > to) { setPos(null); return }
    void Promise.all([listPayments(branch, from, to), listTx(branch, from, to)]).then(([p, t]) => { if (alive) { setPos(expectedPos(p, t, branch, source as Src, from, to)); setKnown(p.length > 0) } }).catch(() => { if (alive) setPos(null) })
    return () => { alive = false }
  }, [branch, source, from, to])

  const diff = pos === null ? null : pos - amount
  const off = known && diff !== null && amount > 0 && diff !== 0

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!branch) return setErr('Hãy chọn cửa hàng.')
    if (from > to) return setErr('Ngày bắt đầu phải trước ngày kết thúc.')
    if (!amount) return setErr('Hãy nhập doanh thu thực tế trên app.')
    if (off && !explain.trim()) return setErr('DT CH đang lệch với DT POS. Hãy điền giải trình.')
    setBusy(true)
    setErr('')
    try {
      let photo = actual?.photo_path ?? null
      if (file) photo = await uploadReceipt(branch, await compressImage(file))
      await saveActual({
        id: actual?.id, branch_id: branch, source, date_from: from, date_to: to, amount, photo_path: photo, explain: explain.trim(),
        explain_status: explain.trim() && status === 'none' ? 'explained' : status, recovery, recovery_status: recStatus,
      })
      toast('Đã lưu doanh thu thực tế')
      onSaved()
      onClose()
    } catch (e2) { setErr(errText(e2)) } finally { setBusy(false) }
  }

  return (
    <Modal title={actual ? 'Sửa doanh thu thực tế' : 'Thêm doanh thu thực tế'} onClose={onClose}>
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <div className="form-grid">
          {branches.length > 1 && (
            <div className="field"><label htmlFor="a-br">Cửa hàng</label>
              <select id="a-br" className="input" value={branch} onChange={(e) => setBranch(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
          )}
          <div className="field"><label htmlFor="a-src">Nguồn tiền</label>
            <select id="a-src" className="input" value={source} onChange={(e) => setSource(e.target.value)}>{ENTRY_SRC.map((s) => <option key={s} value={s}>{SRC_LABEL[s]}</option>)}</select></div>
          <div className="field"><label htmlFor="a-from">Từ ngày</label><input id="a-from" className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="field"><label htmlFor="a-to">Đến ngày</label><input id="a-to" className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="a-amt">Doanh thu thực tế trên app (trước khi trừ nợ, quảng cáo)</label><MoneyInput id="a-amt" value={amount} onChange={setAmount} /></div>
        {pos !== null && (
          <div className={`alert ${off ? 'warn' : ''}`}>
            <div>
              Số phải về theo POS cho kỳ này: <b>{money(pos)}</b>.{' '}
              {amount > 0 && (off ? <>DT CH {diff! > 0 ? 'thấp hơn' : 'cao hơn'} DT POS <b>{money(Math.abs(diff!))}</b>, cần giải trình.</> : <>DT CH khớp DT POS.</>)}
            </div>
          </div>
        )}
        <div className="field"><label htmlFor="a-photo">Ảnh chụp màn hình app</label>
          <input id="a-photo" className="input" type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {actual?.photo_path && !file && <span className="mem-caption">Đã có ảnh. Chọn ảnh mới nếu muốn thay.</span>}</div>
        <div className="field"><label htmlFor="a-ex">Giải trình {off && <span className="neg">(bắt buộc)</span>}</label>
          <textarea id="a-ex" className="input" value={explain} onChange={(e) => setExplain(e.target.value)} placeholder="Ví dụ: Hủy 3 đơn, khách hoàn tiền" /></div>
        {canEdit && (
          <div className="form-grid">
            <div className="field"><label htmlFor="a-st">Trạng thái giải trình</label>
              <select id="a-st" className="input" value={status} onChange={(e) => setStatus(e.target.value as Actual['explain_status'])}>
                {(Object.keys(STATUS_LABEL) as (keyof typeof STATUS_LABEL)[]).map((k) => <option key={k} value={k}>{STATUS_LABEL[k]}</option>)}</select></div>
            <div className="field"><label htmlFor="a-rec">Truy thu (đ)</label><MoneyInput id="a-rec" value={recovery} onChange={setRecovery} /></div>
            <div className="field"><label htmlFor="a-rs">Tình trạng truy thu</label>
              <select id="a-rs" className="input" value={recStatus} onChange={(e) => setRecStatus(e.target.value as Actual['recovery_status'])}>
                <option value="pending">Chưa thu</option><option value="collected">Đã thu</option></select></div>
          </div>
        )}
        {err && <div className="alert bad" role="alert">{err}</div>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="mem-btn" onClick={onClose}>Hủy</button>
          <button className="mem-btn mem-btn-primary" disabled={busy}>{busy ? 'Đang lưu...' : 'Lưu'}</button>
        </div>
      </form>
    </Modal>
  )
}
