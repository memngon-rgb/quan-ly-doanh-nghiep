import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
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
  info: ReactNode             // dòng chi tiết khi trỏ chuột
}

/** Cột nhóm: mỗi nhóm 1–2 cột + vạch TB tùy chọn. Trỏ chuột vào nhóm để xem số ở dòng chi tiết phía trên. */
export function GroupBars({ groups, height = 240, fmt = short, ariaLabel, emptyInfo }: {
  groups: BarGroup[]; height?: number; fmt?: (n: number) => string; ariaLabel: string; emptyInfo?: ReactNode
}) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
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

export interface LineSeries { key: string; label: string; color: string; dash?: string; values: (number | null)[] }

/** Biểu đồ đường (vd lũy kế theo ngày trong tháng). xs = nhãn trục hoành theo từng điểm (1..n). */
export function LineChart({ xs, series, height = 240, xTickEvery = 5, info, ariaLabel, fmt = short }: {
  xs: number[]; series: LineSeries[]; height?: number; xTickEvery?: number
  info: (i: number) => ReactNode; ariaLabel: string; fmt?: (n: number) => string
}) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const padL = 46, padR = 70, padT = 12, padB = 22
  const ph = height - padT - padB
  const max = Math.max(0, ...series.flatMap((s) => s.values.map((v) => v ?? 0)))
  const ys = ticks(max)
  const top = ys[ys.length - 1]
  const n = xs.length
  const pw = Math.max(1, w - padL - padR)
  const x = (i: number) => padL + (n > 1 ? (i / (n - 1)) * pw : pw / 2)
  const y = (v: number) => padT + ph - (v / top) * ph
  const lastIdx = (vals: (number | null)[]) => { for (let i = vals.length - 1; i >= 0; i--) if (vals[i] != null) return i; return -1 }
  const defIdx = series.length ? lastIdx(series[series.length - 1].values) : -1
  const at = hover ?? (defIdx >= 0 ? defIdx : null)
  // nhãn cuối đường: giãn cách để không chồng nhau
  const ends = series.map((s) => { const i = lastIdx(s.values); return { s, i, yy: i >= 0 ? y(s.values[i]!) : 0 } }).filter((e) => e.i >= 0)
  ends.sort((a, b) => a.yy - b.yy)
  for (let k = 1; k < ends.length; k++) if (ends[k].yy - ends[k - 1].yy < 24) ends[k].yy = ends[k - 1].yy + 24
  function move(e: React.MouseEvent<SVGSVGElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    const i = Math.round(((e.clientX - r.left - padL) / pw) * (n - 1))
    setHover(Math.max(0, Math.min(n - 1, i)))
  }
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="rp-info">{at != null ? info(at) : null}</div>
      <div ref={ref} style={{ width: '100%' }}>
        {w > 0 && (
          <svg className="rp-svg" width={w} height={height} role="img" aria-label={ariaLabel} onMouseMove={move} onMouseLeave={() => setHover(null)}>
            {ys.map((t) => (
              <g key={t}>
                <line x1={padL} x2={padL + pw} y1={y(t)} y2={y(t)} stroke={t === 0 ? '#d5ddd5' : C_GRID} />
                <text x={padL - 6} y={y(t) + 3.5} textAnchor="end" fontSize={10.5} fill={C_MUTED}>{t === 0 ? '0' : fmt(t)}</text>
              </g>
            ))}
            {xs.map((d, i) => (d === 1 || d % xTickEvery === 0) && (
              <text key={i} x={x(i)} y={padT + ph + 15} textAnchor="middle" fontSize={10.5} fill={C_MUTED}>{d}</text>
            ))}
            {at != null && <line x1={x(at)} x2={x(at)} y1={padT} y2={padT + ph} stroke="#c9d3ca" />}
            {series.map((s) => {
              const pts = s.values.map((v, i) => (v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`))
              const segs: string[] = []
              let cur: string[] = []
              pts.forEach((p) => { if (p) cur.push(p); else if (cur.length) { segs.push(cur.join(' ')); cur = [] } })
              if (cur.length) segs.push(cur.join(' '))
              return segs.map((sg, k) => <polyline key={`${s.key}${k}`} points={sg} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={s.dash} strokeLinejoin="round" strokeLinecap="round" />)
            })}
            {at != null && series.map((s) => s.values[at] != null && (
              <circle key={s.key} cx={x(at)} cy={y(s.values[at]!)} r={4} fill={s.color} stroke="#fff" strokeWidth={2} />
            ))}
            {ends.map((e) => (
              <g key={e.s.key}>
                <text x={x(e.i) + 8} y={e.yy - 1} fontSize={11} fontWeight={800} fill={C_AVG}>{fmt(e.s.values[e.i]!)}</text>
                <text x={x(e.i) + 8} y={e.yy + 11} fontSize={10} fill={C_MUTED}>{e.s.label}</text>
              </g>
            ))}
          </svg>
        )}
      </div>
    </div>
  )
}

/** Cột nhỏ theo ngày, co theo bề rộng khung: số trên đầu cột, ngày ở đáy; cột cuối (ngày mới nhất) tô đậm. v = null: chưa có số (gạch ngang), khác với 0. */
export function MiniBars({ bars, target, height = 72, ariaLabel }: {
  bars: { key: string; label: string; v: number | null; title: string }[]; target?: number | null; height?: number; ariaLabel: string
}) {
  const [ref, w] = useWidth<HTMLDivElement>()
  const padT = 14, padB = 14, ph = height - padT - padB, base = padT + ph
  const max = Math.max(1, target ?? 0, ...bars.map((b) => b.v ?? 0))
  const slot = bars.length ? Math.min(44, w / bars.length) : 0
  const bw = Math.max(2, Math.min(24, slot * 0.68))
  const every = Math.max(1, Math.ceil(30 / Math.max(slot, 1)))  // nhãn ngày thưa ra khi hẹp, luôn giữ ngày cuối
  const last = bars.length - 1
  const fits = slot >= String(Math.round(max)).length * 6.5 + 3  // đủ chỗ ghi số trên mọi cột
  return (
    <div ref={ref} style={{ minWidth: 0 }}>
      {w > 0 && bars.length > 0 && (
        <svg className="rp-svg" width={w} height={height} role="img" aria-label={ariaLabel}>
          <line x1={0} x2={slot * bars.length} y1={base + 0.5} y2={base + 0.5} stroke={C_GRID} />
          {bars.map((b, i) => {
            const h = b.v == null ? 0 : (Math.max(0, b.v) / max) * ph
            return <path key={b.key} d={barPath(slot * (i + 0.5) - bw / 2, base - h, bw, h)} fill={i === last ? C_CUR : C_PREV} />
          })}
          {target != null && target > 0 && <line x1={0} x2={slot * bars.length} y1={base - (target / max) * ph} y2={base - (target / max) * ph} stroke={C_AVG} strokeDasharray="3 3" strokeOpacity={0.55} />}
          {bars.map((b, i) => {
            const cx = slot * (i + 0.5), h = b.v == null ? 0 : (Math.max(0, b.v) / max) * ph
            return (
              <g key={b.key}>
                <title>{b.title}</title>
                <rect x={slot * i} y={0} width={slot} height={height} fill="transparent" />
                {(fits || i === last) && <text x={cx} y={base - h - 4} textAnchor="middle" fontSize={10.5} fontWeight={i === last ? 800 : 600} fill={b.v == null ? C_MUTED : C_AVG} stroke="#fff" strokeWidth={3} paintOrder="stroke">{b.v == null ? '–' : Math.round(b.v).toLocaleString('vi-VN')}</text>}
                {(last - i) % every === 0 && <text x={cx} y={height - 2} textAnchor="middle" fontSize={9.5} fill={C_MUTED}>{b.label}</text>}
              </g>
            )
          })}
        </svg>
      )}
    </div>
  )
}

/** Chú thích gọn trên đầu thẻ biểu đồ. */
export function Legend({ items }: { items: { label: string; color: string; kind?: 'bar' | 'tick' | 'line' | 'dash' }[] }) {
  return (
    <div className="legend" style={{ flexWrap: 'wrap', gap: '4px 12px', fontSize: 11.5 }}>
      {items.map((it) => (
        <span key={it.label} style={{ whiteSpace: 'nowrap' }}>
          <i style={it.kind === 'tick' || it.kind === 'line' ? { background: it.color, height: 2, width: 12, verticalAlign: 'middle', borderRadius: 1 }
            : it.kind === 'dash' ? { border: `1px dashed ${it.color}`, background: 'none', boxSizing: 'border-box' } : { background: it.color }} />
          {it.label}
        </span>
      ))}
    </div>
  )
}
