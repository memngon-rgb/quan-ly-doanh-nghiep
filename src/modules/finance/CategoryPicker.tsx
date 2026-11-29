import { useEffect, useMemo, useRef, useState } from 'react'
import { catLabel, type Category } from './types'

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase()

type Props = {
  cats: Category[]
  value: string
  onChange: (id: string) => void
  emptyLabel?: string
  id?: string
  ariaLabel?: string
  minWidth?: number
}

/** Chọn danh mục có ô gõ tìm (không phân biệt dấu, tìm theo mã hoặc tên). */
export default function CategoryPicker({ cats, value, onChange, emptyLabel = '— Chưa phân loại —', id, ariaLabel, minWidth }: Props) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const inp = useRef<HTMLInputElement>(null)

  const list = useMemo(() => {
    const k = fold(q.trim())
    return k ? cats.filter((c) => fold(catLabel(c)).includes(k)) : cats
  }, [cats, q])

  useEffect(() => {
    if (!open) return
    const off = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', off)
    return () => document.removeEventListener('mousedown', off)
  }, [open])

  useEffect(() => { setHi(0) }, [q, open])

  const cur = cats.find((c) => c.id === value)
  const items = [{ id: '', label: emptyLabel }, ...list.map((c) => ({ id: c.id, label: catLabel(c) }))]

  function pick(i: string) { onChange(i); setOpen(false); setQ('') }

  function key(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, items.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); const it = items[hi]; if (it) pick(it.id) }
    else if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) }
  }

  return (
    <div ref={box} style={{ position: 'relative', minWidth }}>
      <button type="button" id={id} aria-label={ariaLabel} className="input" onClick={() => { setOpen((o) => !o); setTimeout(() => inp.current?.focus(), 0) }}
        style={{ textAlign: 'left', cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: cur ? undefined : '#7a857a' }}>
        {cur ? catLabel(cur) : emptyLabel}
      </button>
      {open && (
        <div style={{ position: 'absolute', zIndex: 50, left: 0, top: 'calc(100% + 4px)', minWidth: 280, width: '100%', background: '#fff', border: '1px solid #dfe6df', borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,.12)', padding: 6 }}>
          <input ref={inp} className="input" placeholder="Gõ tên hoặc mã danh mục…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={key} />
          <div style={{ maxHeight: 260, overflowY: 'auto', marginTop: 6 }} role="listbox">
            {items.map((it, i) => (
              <div key={it.id || 'none'} role="option" aria-selected={it.id === value} onMouseDown={(e) => { e.preventDefault(); pick(it.id) }} onMouseEnter={() => setHi(i)}
                style={{ padding: '8px 10px', borderRadius: 8, cursor: 'pointer', background: i === hi ? '#eaf1ea' : undefined, fontWeight: it.id === value ? 600 : undefined }}>
                {it.label}
              </div>
            ))}
            {list.length === 0 && <div className="mem-caption" style={{ padding: '8px 10px' }}>Không tìm thấy danh mục phù hợp</div>}
          </div>
        </div>
      )}
    </div>
  )
}
