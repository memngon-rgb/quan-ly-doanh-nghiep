import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { short } from '../../../core/format'

/* Biểu đồ SVG tự vẽ cho Báo cáo kinh doanh: vẽ theo đúng bề rộng thật (đo bằng ResizeObserver) nên chữ không bị co. */

export const C_CUR = '#12664e'   // kỳ đang xem
export const C_PREV = '#8cc5a6'  // kỳ so sánh
export const C_AVG = '#17302d'   // vạch TB
const C_GRID = '#edf1ec'
const C_MUTED = '#788a86'
const C_HOVER = '#f2f6f1'

/** Đo bề rộng phần tử (px). */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setW(el.clientWidth)
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(raw))
  const f = raw / p
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p
}
/** Mốc trục tung tròn số: 0, s, 2s… phủ được max. */
export function ticks(max: number, n = 4): number[] {
  if (!(max > 0)) return [0, 1]
  const s = niceStep(max / n)
  const out: number[] = []
  for (let v = 0; v <= Math.ceil(max / s) * s + s / 2; v += s) out.push(v)
  return out
}

/** Thanh có bo góc trên 3px, đáy phẳng tựa trục. */
function barPath(x: number, y: number, w: number, h: number) {
  if (h <= 0 || w <= 0) return ''
  const r = Math.min(3, w / 2, h)
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
}

export interface Bar { v: number | null; color: string; /** khung nét đứt tới giá trị này (vd tuần đang chạy quy ra 7 ngày) */ ghost?: number | null }
export interface BarGroup {
  key: string; label: string; sub?: string
  bars: Bar[]
  tick?: number | null        // vạch ngang (TB)
  top?: string                // nhãn trên đầu nhóm
  showTop?: boolean           // luôn hiện nhãn trên đầu (mặc định chỉ khi trỏ chuột / nhóm nổi bật)
  hl?: boolean                // nhóm nổi bật (ngày/tuần đang xem)
  na?: boolean                // chưa có số (khác bằng 0): vẽ ô gạch chéo
  info: ReactNode             // dòng chi tiết khi trỏ chuột
}

/** Cột nhóm: mỗi nhóm 1–2 cột + vạch TB tùy chọn. Trỏ chuột vào nhóm để xem số ở dòng chi tiết phía trên. */
export function GroupBars({ groups, height = 240, fmt = short, ariaLabel, emptyInfo }: {
  groups: BarGroup[]; height?: number; fmt?: (n: number) => string; ariaLabel: string; emptyInfo?: ReactNode
}) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const naId = useId()
  const padL = 46, padR = 6, padT = 20, padB = groups.some((g) => g.sub) ? 34 : 22
  const ph = height - padT - padB
  const max = Math.max(0, ...groups.flatMap((g) => [...g.bars.flatMap((b) => [b.v ?? 0, b.ghost ?? 0]), g.tick ?? 0]))
  const ys = ticks(max)
  const top = ys[ys.length - 1]
  const y = (v: number) => padT + ph - (v / top) * ph
  const pw = Math.max(0, w - padL - padR)
  const gw = groups.length ? pw / groups.length : 0
  const every = Math.max(1, Math.ceil(34 / Math.max(gw, 1)))
  const hlIdx = groups.findIndex((g) => g.hl)
  const infoIdx = hover ?? (hlIdx >= 0 ? hlIdx : null)
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="rp-info">{infoIdx != null ? groups[infoIdx]?.info : emptyInfo}</div>
      <div ref={ref} style={{ width: '100%' }}>
        {w > 0 && (
          <svg className="rp-svg" width={w} height={height} role="img" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
            <defs><pattern id={naId} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1={0} y1={0} x2={0} y2={6} stroke="#d6ddd8" strokeWidth={2} /></pattern></defs>
            {ys.map((t) => (
              <g key={t}>
                <line x1={padL} x2={w - padR} y1={y(t)} y2={y(t)} stroke={t === 0 ? '#d5ddd5' : C_GRID} />
                <text x={padL - 6} y={y(t) + 3.5} textAnchor="end" fontSize={10.5} fill={C_MUTED}>{t === 0 ? '0' : fmt(t)}</text>
              </g>
            ))}
            {groups.map((g, i) => {
              const x0 = padL + i * gw
              const on = hover === i
              const inner = gw * (g.bars.length > 1 ? 0.74 : 0.6)
              const bw = Math.max(2, Math.min(g.bars.length > 1 ? 26 : 36, (inner - (g.bars.length - 1) * 2) / g.bars.length))
              const totalW = bw * g.bars.length + (g.bars.length - 1) * 2
              const bx = x0 + (gw - totalW) / 2
              const hiV = Math.max(0, ...g.bars.map((b) => Math.max(b.v ?? 0, b.ghost ?? 0)), g.tick ?? 0)
              // nhãn trục: luôn hiện nhóm nổi bật, bỏ nhãn thường nằm sát nó để không đè chữ
              const showLabel = g.hl || on || (i % every === 0 && (hlIdx < 0 || Math.abs(i - hlIdx) >= every))
              // nhãn trên cột: chỉ hiện hết khi cột đủ rộng, không thì chỉ nhóm nổi bật / đang trỏ
              const topFits = g.top != null && g.top.length * 6.6 + 4 <= gw
              return (
                <g key={g.key}>
                  {(on || g.hl) && <rect x={x0 + 1} y={padT - 16} width={gw - 2} height={ph + 16} rx={6} fill={g.hl && !on ? '#f4f8f3' : C_HOVER} />}
                  {g.na && <rect x={bx} y={padT + ph * 0.6} width={totalW} height={ph * 0.4} fill={`url(#${naId})`} />}
                  {g.bars.map((b, k) => {
                    const x = bx + k * (bw + 2)
                    return (
                      <g key={k}>
                        {b.ghost != null && b.ghost > (b.v ?? 0) && (
                          <rect x={x + 0.5} y={y(b.ghost)} width={bw - 1} height={y(b.v ?? 0) - y(b.ghost)} fill="none" stroke={b.color} strokeDasharray="3 2" rx={2} />
                        )}
                        {b.v != null && b.v > 0 && <path d={barPath(x, y(b.v), bw, padT + ph - y(b.v))} fill={b.color} />}
                      </g>
                    )
                  })}
                  {g.tick != null && g.tick > 0 && (
                    <line x1={bx - 3} x2={bx + totalW + 3} y1={y(g.tick)} y2={y(g.tick)} stroke={C_AVG} strokeWidth={2} strokeLinecap="round" opacity={0.75} />
                  )}
                  {g.top && ((g.showTop && topFits) || g.hl || on) && (
                    <text x={x0 + gw / 2} y={y(hiV) - 5} textAnchor="middle" fontSize={11} fontWeight={800} fill={C_AVG}>{g.top}</text>
                  )}
                  {showLabel && (
                    <text x={x0 + gw / 2} y={padT + ph + 14} textAnchor="middle" fontSize={11} fontWeight={g.hl ? 800 : 600} fill={g.hl ? C_AVG : C_MUTED}>{g.label}</text>
                  )}
                  {g.sub && showLabel && (
                    <text x={x0 + gw / 2} y={padT + ph + 27} textAnchor="middle" fontSize={10} fill={C_MUTED}>{g.sub}</text>
                  )}
                  <rect x={x0} y={0} width={gw} height={height} fill="transparent" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />
                </g>
              )
            })}
          </svg>
        )}
      </div>
    </div>
  )
}

/** Chú thích gọn trên đầu thẻ biểu đồ. */
export function Legend({ items }: { items: { label: string; color: string; kind?: 'bar' | 'tick' | 'dash' }[] }) {
  return (
    <div className="legend" style={{ flexWrap: 'wrap', gap: '4px 12px', fontSize: 11.5 }}>
      {items.map((it) => (
        <span key={it.label} style={{ whiteSpace: 'nowrap' }}>
          <i style={it.kind === 'tick' ? { background: it.color, height: 2, width: 12, verticalAlign: 'middle', borderRadius: 1 }
            : it.kind === 'dash' ? { border: `1px dashed ${it.color}`, background: 'none', boxSizing: 'border-box' } : { background: it.color }} />
          {it.label}
        </span>
      ))}
    </div>
  )
}
