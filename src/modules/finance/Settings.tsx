import { useMemo, useState, type FormEvent } from 'react'
import { Empty, ErrorBox, Loading, PageHead, errText, useAsync, useToast } from '../../core/ui'
import { listCategories, saveCategory } from './api'
import { GROUP_LABEL, PL_SECTION_LABEL, type Category, type Group, type PlSection, type TxType } from './types'

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase()
const SECTIONS: Record<TxType, PlSection[]> = {
  income: ['revenue', 'other_income', 'transfer'],
  expense: ['deduct', 'cogs_nvl', 'cogs_supplies', 'kitchen', 'store', 'office', 'invest', 'debt', 'event', 'transfer', 'other'],
}
const PREFIX: Record<PlSection, string> = {
  revenue: 'THU', other_income: 'THU', transfer: 'NB', deduct: 'GG', cogs_nvl: 'GV', cogs_supplies: 'GV', kitchen: 'BEP',
  store: 'CH', office: 'VP', invest: 'DT', debt: 'NO', event: 'SK', other: 'KH',
}
const grpOf = (s: PlSection): Group => (s === 'revenue' ? 'revenue' : s === 'cogs_nvl' || s === 'cogs_supplies' ? 'cogs' : 'other')

export default function FinanceSettings() {
  const toast = useToast()
  const cats = useAsync(listCategories, [])
  const [name, setName] = useState('')
  const [type, setType] = useState<TxType>('expense')
  const [sec, setSec] = useState<PlSection>('kitchen')
  const [fq, setFq] = useState('')
  const [fType, setFType] = useState<'' | TxType>('')
  const [fSec, setFSec] = useState('')
  const [fStatus, setFStatus] = useState<'' | 'on' | 'off'>('')
  const shown = useMemo(() => {
    const k = fold(fq.trim())
    return (cats.data ?? []).filter((c) =>
      (!fType || c.type === fType) && (!fSec || (c.pl_section || 'other') === fSec) &&
      (!fStatus || (fStatus === 'on') === c.is_active) && (!k || fold(`${c.code ?? ''} ${c.name}`).includes(k)))
  }, [cats.data, fq, fType, fSec, fStatus])

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    try {
      const p = PREFIX[sec]
      const re = new RegExp(`^${p}(\\d+)$`)
      const next = Math.max(0, ...(cats.data ?? []).map((c) => Number(re.exec(c.code ?? '')?.[1] ?? 0))) + 1
      await saveCategory({ name: name.trim(), type, grp: grpOf(sec), pl_section: sec, code: `${p}${String(next).padStart(2, '0')}` })
      setName('')
      toast('Đã thêm danh mục')
      cats.reload()
    } catch (e2) { toast(errText(e2), true) }
  }
  async function toggle(c: Category) {
    try { await saveCategory({ ...c, is_active: !c.is_active }); cats.reload() } catch (e) { toast(errText(e), true) }
  }

    return (
    <div className="stack">
      <PageHead eyebrow="Tài chính" title="Danh mục thu chi" sub="Nhóm của danh mục là mục trong báo cáo P&L (giá vốn, bếp, cửa hàng, văn phòng…). Danh mục mới tự có mã theo nhóm." />
      <form className="mem-card row" onSubmit={(e) => void add(e)}>
        <div className="field" style={{ flex: 1, minWidth: 180 }}><label htmlFor="cn">Tên danh mục mới</label><input id="cn" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ví dụ: Gas, Bao bì" /></div>
        <div className="field"><label htmlFor="ct">Loại</label>
          <select id="ct" className="input" value={type} onChange={(e) => { const t = e.target.value as TxType; setType(t); setSec(SECTIONS[t][0]) }}>
            <option value="expense">Chi</option><option value="income">Thu</option></select></div>
        <div className="field"><label htmlFor="cg">Nhóm</label>
          <select id="cg" className="input" value={sec} onChange={(e) => setSec(e.target.value as PlSection)}>
            {SECTIONS[type].map((g) => <option key={g} value={g}>{PL_SECTION_LABEL[g]}</option>)}</select></div>
        <button className="mem-btn mem-btn-primary" style={{ alignSelf: 'flex-end', minHeight: 42 }}>Thêm</button>
      </form>
      <div className="mem-card">
        {cats.loading ? <Loading /> : cats.error ? <ErrorBox error={cats.error} retry={cats.reload} /> : !cats.data?.length ? <Empty title="Chưa có danh mục" /> : (
          <div className="stack">
            <div className="row">
              <input className="input" style={{ flex: 1, minWidth: 200 }} placeholder="Tìm theo tên hoặc mã danh mục…" value={fq} onChange={(e) => setFq(e.target.value)} aria-label="Tìm danh mục" />
              <select className="input" style={{ width: 'auto' }} value={fType} onChange={(e) => setFType(e.target.value as '' | TxType)} aria-label="Lọc loại">
                <option value="">Thu và chi</option><option value="income">Chỉ thu</option><option value="expense">Chỉ chi</option></select>
              <select className="input" style={{ width: 'auto', maxWidth: 260 }} value={fSec} onChange={(e) => setFSec(e.target.value)} aria-label="Lọc nhóm">
                <option value="">Mọi nhóm</option>
                {(Object.keys(PL_SECTION_LABEL) as PlSection[]).map((g) => <option key={g} value={g}>{PL_SECTION_LABEL[g]}</option>)}</select>
              <select className="input" style={{ width: 'auto' }} value={fStatus} onChange={(e) => setFStatus(e.target.value as '' | 'on' | 'off')} aria-label="Lọc trạng thái">
                <option value="">Mọi trạng thái</option><option value="on">Đang dùng</option><option value="off">Đã ẩn</option></select>
            </div>
            <div className="mem-caption">{shown.length}/{cats.data.length} danh mục</div>
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>Tên</th><th>Loại</th><th>Nhóm</th><th>Trạng thái</th><th /></tr></thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.id}>
                    <td>{c.code ? <span className="mem-caption">{c.code} · </span> : null}{c.name}</td><td>{c.type === 'income' ? 'Thu' : 'Chi'}</td><td>{c.pl_section ? PL_SECTION_LABEL[c.pl_section] : GROUP_LABEL[c.grp]}</td>
                    <td><span className={`mem-tag ${c.is_active ? 'mem-tag-success' : 'mem-tag-neutral'}`}>{c.is_active ? 'Đang dùng' : 'Đã ẩn'}</span></td>
                    <td className="num"><button className="mem-btn mem-btn-sm" onClick={() => void toggle(c)}>{c.is_active ? 'Ẩn' : 'Dùng lại'}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </div>
        )}
      </div>
    </div>
  )
}
