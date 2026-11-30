/**
 * Trên điện thoại, mỗi dòng bảng hiển thị thành một thẻ (xem styles.css, @media 600px).
 * Hàm này gắn tên cột vào từng ô (data-label) để CSS in ra bên cạnh giá trị.
 * Bảng không muốn chuyển thành thẻ (ví dụ P&L nhiều cột) thêm class "keep".
 */
function labelTable(t: HTMLTableElement) {
  const head = t.tHead?.rows[t.tHead.rows.length - 1]
  if (!head) return
  const names = Array.from(head.cells).map((c) => (c.textContent ?? '').trim())
  for (const body of Array.from(t.tBodies)) {
    for (const row of Array.from(body.rows)) {
      let col = 0
      for (const cell of Array.from(row.cells)) {
        const name = names[col] ?? ''
        if (col > 0 && name && cell.colSpan === 1) cell.setAttribute('data-label', name)
        else cell.removeAttribute('data-label')
        const txt = (cell.textContent ?? '').trim()
        if (col > 0 && (txt === '—' || txt === '–') && !cell.querySelector('*')) cell.setAttribute('data-blank', '1')
        else cell.removeAttribute('data-blank')
        if (txt.length > 22 || cell.querySelector('button,input,select,textarea')) cell.setAttribute('data-wide', '1')
        else cell.removeAttribute('data-wide')
        col += cell.colSpan
      }
    }
  }
}

export function startMobileTables(): () => void {
  let raf = 0
  const run = () => {
    raf = 0
    document.querySelectorAll<HTMLTableElement>('table.tbl:not(.keep)').forEach(labelTable)
  }
  const schedule = () => { if (!raf) raf = requestAnimationFrame(run) }
  const obs = new MutationObserver(schedule)
  obs.observe(document.body, { childList: true, subtree: true })
  schedule()
  return () => { obs.disconnect(); if (raf) cancelAnimationFrame(raf) }
}
