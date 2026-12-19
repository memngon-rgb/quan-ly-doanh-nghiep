import { Fragment, useState } from 'react'
import { num, pct } from '../../core/format'
import type { CostRow, Recipe } from './invLogic'
import { convFactor } from './invLogic'

/** Giá vốn Inventory tháng đang xem: kho → giá; thiếu ở kho đó thì lấy Bếp TT, rồi bình quân các kho */
export type CostLookup = (itemId: string, wh: string) => { price: number; unit: string } | null

export function makeCostLookup(costs: CostRow[], month: string): CostLookup {
  const m = new Map<string, { price: number; unit: string }>()
  const all = new Map<string, { sum: number; n: number; unit: string }>()
  for (const c of costs) {
    if (c.month !== month || !c.avg_price) continue
    const v = { price: Number(c.avg_price), unit: c.unit ?? '' }
    m.set(c.warehouse_id + '|' + c.item_id, v)
    const a = all.get(c.item_id) ?? { sum: 0, n: 0, unit: v.unit }
    a.sum += v.price; a.n++; all.set(c.item_id, a)
  }
  return (id, wh) => {
    const own = m.get(wh + '|' + id) ?? m.get('KBTT|' + id)
    if (own) return own
    const a = all.get(id)
    return a ? { price: a.sum / a.n, unit: a.unit } : null
  }
}

export interface RecipeCalc {
  lines: { id: string; name: string; unit: string; qty: number; price: number | null; cunit: string; amount: number | null; sub: Recipe | null }[]
  total: number
}

export function calcRecipe(r: Recipe, recipes: Recipe[], cost: CostLookup, wh: string): RecipeCalc {
  const lines = r.lines.map((l) => {
    const c = cost(l.id, wh)
    const f = c ? convFactor(l.unit, c.unit) : null
    const sub = recipes.find((x) => x.active && x.item_id === l.id && x.recipe_id !== r.recipe_id) ?? null
    return { ...l, qty: Number(l.qty), price: c?.price ?? null, cunit: c?.unit ?? '', amount: c && f != null ? Number(l.qty) * f * c.price : null, sub }
  }).sort((a, b) => (b.amount ?? -1) - (a.amount ?? -1))
  return { lines, total: lines.reduce((s, l) => s + (l.amount ?? 0), 0) }
}

const th = { textAlign: 'center' as const }
const q2 = (v: number) => v.toLocaleString('vi-VN', { maximumFractionDigits: 2 })

/**
 * Bảng công thức: NVL, định lượng, giá vốn NVL, thành tiền, tỉ trọng.
 * Dòng là bán thành phẩm có công thức riêng thì bấm ▸ để mở công thức của nó ngay bên dưới.
 */
export function RecipeTable({ recipe, recipes, cost, wh, depth = 0 }: { recipe: Recipe; recipes: Recipe[]; cost: CostLookup; wh: string; depth?: number }) {
  const [open, setOpen] = useState<string | null>(null)
  const det = calcRecipe(recipe, recipes, cost, wh)
  return (
    <table className="tbl keep">
      <thead><tr>
        <th style={th}>{depth ? `Công thức ${recipe.item_name ?? ''} (1 ${recipe.unit ?? ''})` : 'Nguyên vật liệu'}</th>
        <th style={th}>Định lượng</th><th style={th}>Giá vốn NVL</th><th style={th}>Thành tiền</th><th style={th}>Tỉ trọng</th>
      </tr></thead>
      <tbody>
        {det.lines.map((l) => {
          const canOpen = !!l.sub && depth < 2
          const isOpen = canOpen && open === l.id
          return (
            <Fragment key={l.id}>
              <tr onClick={canOpen ? (e) => { e.stopPropagation(); setOpen(isOpen ? null : l.id) } : undefined} style={canOpen ? { cursor: 'pointer' } : undefined}>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {canOpen ? <span aria-hidden style={{ display: 'inline-block', width: 14 }}>{isOpen ? '▾' : '▸'}</span> : depth > 0 || det.lines.some((x) => x.sub) ? <span style={{ display: 'inline-block', width: 14 }} /> : null}
                  {l.name}{l.sub && <span className="mem-caption"> · bán thành phẩm</span>}
                </td>
                <td className="num">{q2(l.qty)} {l.unit}</td>
                <td className="num">{l.price != null ? `${q2(l.price)}/${l.cunit}` : '—'}</td>
                <td className="num">{l.amount != null ? num(l.amount) : '—'}</td>
                <td className="num">{l.amount != null && det.total ? pct(l.amount / det.total) : '—'}</td>
              </tr>
              {isOpen && l.sub && (
                <tr className="sub"><td colSpan={5} style={{ paddingLeft: 24 }}>
                  <RecipeTable recipe={l.sub} recipes={recipes} cost={cost} wh={wh} depth={depth + 1} />
                </td></tr>
              )}
            </Fragment>
          )
        })}
        <tr className="total"><td><b>Tổng theo công thức</b></td><td /><td /><td className="num"><b>{num(det.total)}</b></td><td /></tr>
      </tbody>
    </table>
  )
}

