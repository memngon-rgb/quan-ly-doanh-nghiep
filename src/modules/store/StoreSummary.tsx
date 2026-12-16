import { useMemo, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../core/auth'
import type { Range } from '../../core/DateRange'
import { addDays, money, num, today, vnDate } from '../../core/format'
import { ErrorBox, Loading, useAsync } from '../../core/ui'
import { listShiftCloses } from '../finance/api'
import type { ShiftClose, ShiftLine, SlipSales } from '../finance/types'
import { listCustomerReviews, listAppReviews, listHandovers, listMeters, listUtilityMonths, type CashHandover, type Meter } from './api'
import { dailyUse } from './utility'
import { GOOGLE, googleTrend } from './AppReviews'
import { isBad, summarize } from './CustomerReviews'
import { bookStartOf, cashBook, dm } from './cashBook'
import { nextHandoverDate } from './cashLogic'

const SRCS: [string, string][] = [['cash', 'Tiền mặt'], ['momo', 'MoMo'], ['transfer', 'Chuyển khoản'], ['grab', 'Grab'], ['shopee', 'ShopeeFood'], ['be', 'Be'], ['gsm', 'Xanh SM']]
const LOOKBACK = 45
const DEFAULT_KWH_PRICE = 3870
const netOf = (v?: SlipSales) => (v ? v.gross - v.discount - v.commission : 0)
const expectedOf = (c: ShiftClose, l: ShiftLine) =>
  l.src === 'cash' ? l.pos - c.expenses.reduce((s, x) => s + x.amount, 0) + c.other_income.reduce((s, x) => s + x.amount, 0) : l.pos
const nfW = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const nf1 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 })
const star = (n: number) => n.toFixed(1).replace('.', ',')
const pct = (n: number) => `${n > 0 ? '+' : ''}${Math.round(n * 100)}%`

type Tile = { label: string; v: ReactNode; sub?: ReactNode; tone?: 'main' | 'bad' }

/** Lưới ô số: nhãn, số, dòng phụ, tất cả căn giữa. cols = số cột cố định (mặc định tự chia). */
function Tiles({ items, cols }: { items: (Tile | false)[]; cols?: number }) {
  return (
    <div className={`ov-tiles${cols ? ` c${cols}` : ''}`}>
      {items.filter((t): t is Tile => !!t).map((t) => (
        <div key={t.label} className={`ov-tile${t.tone ? ` ${t.tone}` : ''}`}><span>{t.label}</span><b>{t.v}</b>{t.sub ? <small>{t.sub}</small> : null}</div>
      ))}
    </div>
  )
}

function Card({ title, tag, more, children }: { title: string; tag?: ReactNode; more?: () => void; children: ReactNode }) {
  return (
    <div className="mem-card ov-card">
      <div className="ov-head">
        <div className="section-title">{title}{tag}</div>
        {more && <button className="mem-btn mem-btn-sm" onClick={more}>Xem chi tiết</button>}
      </div>
      {children}
    </div>
  )
}

/** ▲ tăng (đỏ) / ▼ giảm (xanh) so với lần ghi trước. */
function Cmp({ delta, diff, fmt }: { delta: number; diff: number | null; fmt: (n: number) => string }) {
  const flat = diff !== null ? Math.abs(diff) < 0.005 : delta === 0
  const up = delta > 0
  return <span className={`ut-cmp${flat ? '' : up ? ' up' : ' dn'}`}>{flat ? '= ' : up ? '▲ +' : '▼ '}{fmt(delta)}{diff !== null && !flat ? ` (${pct(diff)})` : ''} so hôm trước</span>
}

/** Tổng quan báo cáo của cửa hàng trong khoảng ngày: doanh thu, sổ quỹ, điện nước, đánh giá. */
export default function StoreSummary({ range }: { range: Range }) {
  const { branchId, can } = useAuth()
  const navigate = useNavigate()
  const now = today()
  const to = range.to > now ? now : range.to
  const back = addDays(now, -LOOKBACK)
  const seeSales = can('store.close|store.revenue|store.view')
  const seeCash = can('store.close|store.cash|store.view')
  const seeReview = can('store.review|store.view')
  const seeUtility = can('store.utility|store.view')

  const slips = useAsync(() => (seeCash ? listHandovers(branchId) : Promise.resolve([] as CashHandover[])), [branchId])
  // Ca chốt lấy từ đầu sổ quỹ (tháng có phiếu nộp đầu tiên) để tồn đầu kỳ đúng như tab Quỹ tiền mặt
  const shiftFrom = useMemo(() => {
    if (slips.loading) return ''
    const byBr = new Map<string, CashHandover[]>()
    for (const h of slips.data ?? []) byBr.set(h.branch_id, [...(byBr.get(h.branch_id) ?? []), h])
    let m = range.from < back ? range.from : back
    m = `${m.slice(0, 7)}-01`
    for (const list of byBr.values()) { const s = bookStartOf(list, back); if (s < m) m = s }
    return m
  }, [slips.loading, slips.data, range.from, back])
  const shifts = useAsync(() => (shiftFrom && (seeSales || seeCash) ? listShiftCloses(branchId, shiftFrom, now) : Promise.resolve([] as ShiftClose[])), [branchId, shiftFrom, now])
  const custs = useAsync(() => (seeReview ? listCustomerReviews(branchId, range.from, to) : Promise.resolve([])), [branchId, range.from, to])
  // lấy thêm 60 ngày trước để khoảng ngắn (hôm nay) vẫn thấy điểm Google ghi gần nhất
  const reviews = useAsync(() => (seeReview ? listAppReviews(branchId, addDays(range.from, -60), to) : Promise.resolve([])), [branchId, range.from, to])
  const meters = useAsync(() => (seeUtility ? listMeters(branchId, addDays(range.from, -40), to) : Promise.resolve([] as Meter[])), [branchId, range.from, to])
  const bills = useAsync(() => (seeUtility ? listUtilityMonths(branchId) : Promise.resolve([])), [branchId])
  const go = (path: string, tab: string) => () => navigate(path, { state: { tab } })

  const sales = useMemo(() => {
    const list = (shifts.data ?? []).filter((c) => c.close_date >= range.from && c.close_date <= to)
    const by = new Map<string, { pos: number; actual: number; diff: number }>()
    let net = 0, bills = 0
    for (const c of list) {
      net += netOf(c.sales?.counter) + netOf(c.sales?.app)
      bills += (c.sales?.counter?.bills ?? 0) + (c.sales?.app?.bills ?? 0)
      for (const l of c.lines) {
        // pos = phải thu: POS, riêng tiền mặt đã trừ chi và cộng thu khác trong ca
        const v = by.get(l.src) ?? { pos: 0, actual: 0, diff: 0 }
        v.pos += expectedOf(c, l); v.actual += l.actual ?? 0; v.diff += (l.actual ?? 0) - expectedOf(c, l)
        by.set(l.src, v)
      }
    }
    // luôn đủ các phương thức (chưa có số thì bằng 0) để bảng giữ nguyên khung
    const rows = SRCS.map(([k, label]) => ({ k, label, ...(by.get(k) ?? { pos: 0, actual: 0, diff: 0 }) }))
    const sum = rows.reduce((s, r) => ({ pos: s.pos + r.pos, actual: s.actual + r.actual, diff: s.diff + r.diff }), { pos: 0, actual: 0, diff: 0 })
    return { count: list.length, net, bills, rows, sum }
  }, [shifts.data, range.from, to])

  // Sổ quỹ: tính riêng từng cửa hàng (mỗi nơi một ngày mở sổ) rồi cộng lại
  const cash = useMemo(() => {
    const all = shifts.data ?? [], list = slips.data ?? []
    const ids = [...new Set([...all.map((c) => c.branch_id), ...list.map((h) => h.branch_id)])]
    const s = { open: 0, thu: 0, chi: 0, inc: 0, paid: 0, waiting: 0, close: 0, float: 0 }
    for (const id of ids) {
      const mine = list.filter((h) => h.branch_id === id)
      const b = cashBook(all.filter((c) => c.branch_id === id), mine, range.from, to, bookStartOf(mine, back))
      s.open += b.open; s.thu += b.thu; s.chi += b.chi; s.inc += b.inc; s.paid += b.paid; s.waiting += b.waiting; s.close += b.close; s.float += b.float
    }
    return { ...s, any: ids.length > 0 }
  }, [shifts.data, slips.data, range.from, to, back])

  const google = useMemo(() => {
    const rows = (custs.data ?? []).filter((r) => r.channel === GOOGLE)
    const all = reviews.data ?? []
    const inRange = googleTrend(all.filter((r) => r.review_date >= range.from))
    const before = googleTrend(all)
    const trend = inRange ?? (before && { ...before, ratingFrom: null, added: null })
    const delta = trend && trend.rating != null && trend.ratingFrom != null ? Math.round((trend.rating - trend.ratingFrom) * 10) / 10 : 0
    const worst = rows.filter(isBad).slice(0, 3)
    return { cs: summarize(rows), trend, delta, worst }
  }, [custs.data, reviews.data, range.from])

  const ut = useMemo(() => {
    const rows = meters.data ?? []
    const branches = [...new Set(rows.map((r) => r.branch_id))]
    const ym = to.slice(0, 7)
    const one = (k: 'electric' | 'water') => {
      let used = 0, days = 0, cost: number | null = 0
      let last = 0, prev = 0, lastDate = '', both = false
      for (const b of branches) {
        const rs = rows.filter((r) => r.branch_id === b && r.read_date <= to).map((r) => ({ date: r.read_date, value: r[k] }))
        const all = dailyUse(rs)
        const du = all.filter((x) => x.date >= range.from)
        const u = du.reduce((s, x) => s + x.use, 0)
        used += u; days = Math.max(days, du.reduce((s, x) => s + x.days, 0))
        // lần ghi gần nhất so với lần ghi trước đó (bình quân mỗi ngày, như tab Điện nước)
        const a = all[all.length - 1], p = all[all.length - 2]
        if (a) { last += a.use / a.days; if (a.date > lastDate) lastDate = a.date }
        if (a && p) { prev += p.use / p.days; both = true }
        // đơn giá theo hóa đơn gần nhất trước tháng của ngày cuối (đã gồm VAT), như tab Điện nước
        const bill = (bills.data ?? []).filter((x) => x.branch_id === b && x.month < ym && (k === 'electric' ? (x.kwh ?? 0) > 0 && (x.electric_cost ?? 0) > 0 : (x.m3 ?? 0) > 0 && (x.water_cost ?? 0) > 0))
          .sort((x, y) => (x.month < y.month ? 1 : -1))[0]
        const price = bill ? (k === 'electric' ? (bill.electric_cost as number) / (bill.kwh as number) : (bill.water_cost as number) / (bill.m3 as number)) : k === 'electric' ? DEFAULT_KWH_PRICE : null
        cost = cost === null || price === null ? (u ? null : cost) : cost + u * price
      }
      const delta = both ? last - prev : null
      return { used, perDay: days ? used / days : 0, cost, last, lastDate, delta, diff: both && prev > 0 ? (last - prev) / prev : null }
    }
    return { electric: one('electric'), water: one('water') }
  }, [meters.data, bills.data, range.from, to])

  const state = (a: { loading: boolean; error: unknown; reload: () => void }) => (a.loading ? <Loading /> : a.error ? <ErrorBox error={a.error} retry={a.reload} /> : null)

  return (
    <div className="stack">
      {seeSales && (
        <Card title="Doanh thu" more={can('store.close') ? go('/store/sales', 'close') : undefined}>
          {state(slips) ?? state(shifts) ?? (
            <>
              <Tiles items={[
                { label: 'Doanh thu net', v: money(sales.net), sub: `${sales.count} ca đã chốt`, tone: 'main' },
                { label: 'Số hóa đơn', v: num(sales.bills) },
                { label: 'TB / hóa đơn', v: sales.bills ? money(sales.net / sales.bills) : '—' },
                { label: 'Thực thu', v: money(sales.sum.actual) },
                { label: 'Chênh lệch', v: sales.sum.diff ? num(sales.sum.diff) : '—', tone: sales.sum.diff ? 'bad' : undefined },
              ]} />
              <div className="table-wrap"><table className="tbl keep cf-tbl ss-tbl ov-tbl">
                <thead><tr><th>Phương thức</th><th>Phải thu</th><th>Thực thu</th><th>Chênh lệch</th></tr></thead>
                <tbody>{sales.rows.map((r) => (
                  <tr key={r.k}><td>{r.label}</td><td className="num">{num(r.pos)}</td><td className="num">{num(r.actual)}</td><td className={`num ${r.diff ? 'cf-bad' : ''}`}>{r.diff ? num(r.diff) : '—'}</td></tr>
                ))}</tbody>
                <tfoot><tr><th>Tổng</th><th className="num">{num(sales.sum.pos)}</th><th className="num">{num(sales.sum.actual)}</th><th className="num">{sales.sum.diff ? num(sales.sum.diff) : '—'}</th></tr></tfoot>
              </table></div>
            </>
          )}
        </Card>
      )}

      <div className="ov-2">
        {seeCash && (
          <Card title="Sổ quỹ tiền mặt" more={go('/store/cash', 'cash')}>
            {state(slips) ?? state(shifts) ?? (
              <div className="ov-ut">
                <div className="ov-ut-row">
                <div className="ov-ut-name"><b>Thu chi trong kỳ</b></div>
                <Tiles cols={4} items={[
                  { label: 'Tồn đầu kỳ', v: money(cash.open) },
                  { label: 'Thu', v: money(cash.thu), sub: cash.inc ? `gồm thu khác ${num(cash.inc)}` : undefined },
                  { label: 'Chi', v: money(cash.chi), sub: cash.paid ? `gồm nộp ${num(cash.paid)}` : undefined },
                  { label: 'Tồn cuối kỳ', v: money(cash.close), tone: 'main' },
                ]} />
                </div>
                <div className="ov-ut-row">
                <div className="ov-ut-name"><b>Tiền đang giữ</b></div>
                <Tiles cols={4} items={[
                  { label: 'Tiền két', v: money(cash.float) },
                  { label: 'Tổng tiền', v: money(cash.paid + cash.close) },
                  { label: 'Đã nộp', v: money(cash.paid), sub: cash.waiting ? `${num(cash.waiting)} chờ QLVH nộp` : undefined },
                  { label: 'Chưa nộp', v: money(cash.close), sub: to === now && cash.close > 0 ? `dự kiến nộp ${dm(nextHandoverDate(now))}` : undefined, tone: cash.close > 0 ? 'main' : undefined },
                ]} />
                </div>
              </div>
            )}
          </Card>
        )}

        {seeUtility && (
          <Card title="Điện nước" more={go('/store/utilities', 'utility')}>
            {state(meters) ?? (
              <div className="ov-ut">
                {([['electric', 'Điện', 'kWh'], ['water', 'Nước', 'm³']] as const).map(([k, label, unit]) => {
                  const x = ut[k]
                  const f = (n: number) => (k === 'electric' ? num(n) : nfW.format(n))
                  const g = (n: number) => (k === 'electric' ? nf1 : nfW).format(n)
                  return (
                    <div key={k} className="ov-ut-row">
                      <div className="ov-ut-name"><b>{label}</b><span>{unit}</span></div>
                      <Tiles cols={4} items={[
                        { label: 'Đã dùng', v: f(x.used) },
                        { label: 'BQ / ngày', v: g(x.perDay) },
                        { label: x.lastDate ? `Ngày ${dm(x.lastDate)}` : 'Gần nhất', v: x.lastDate ? g(x.last) : '—', sub: x.delta !== null ? <Cmp delta={x.delta} diff={x.diff} fmt={(n) => g(Math.abs(n))} /> : undefined },
                        { label: 'Thành tiền', v: x.cost === null ? '—' : money(x.cost), sub: 'ước tính, gồm VAT', tone: 'main' },
                      ]} />
                    </div>
                  )
                })}
              </div>
            )}
          </Card>
        )}
      </div>

      {seeReview && (
        <div className="ov-2">
          <Card title="Đánh giá Google" more={go('/store/reviews', 'google')}>
            {state(custs) ?? state(reviews) ?? (
              <>
                <Tiles cols={4} items={[
                  { label: 'Điểm Google', v: google.trend?.rating != null ? `${star(google.trend.rating)} ★` : '—', tone: 'main',
                    sub: google.delta ? `${google.delta > 0 ? '+' : ''}${star(google.delta)} so đầu kỳ` : google.trend ? `ghi ngày ${dm(google.trend.date)}` : undefined },
                  { label: 'Tổng đánh giá', v: google.trend?.total != null ? num(google.trend.total) : '—', sub: google.trend?.added ? `+${num(google.trend.added)} trong kỳ` : undefined },
                  { label: 'Đánh giá mới', v: num(google.cs.total), sub: google.cs.total ? `TB ${star(google.cs.avg)} ★` : undefined },
                  { label: 'Chưa tốt (≤ 3★)', v: num(google.cs.bad), sub: google.cs.total ? `${Math.round((google.cs.bad / google.cs.total) * 100)}%` : undefined, tone: google.cs.bad ? 'bad' : undefined },
                ]} />
                {google.cs.bad > 0 && (
                  <div className="table-wrap"><table className="tbl keep cf-tbl ss-tbl ov-tbl">
                    <thead><tr><th>Nhóm</th><th>Bị chê</th><th>Vấn đề hay gặp</th></tr></thead>
                    <tbody>{google.cs.byGroup.filter((g) => g.count).map((g) => (
                      <tr key={g.key}><td>{g.label}</td><td className="num cf-bad">{num(g.count)}</td><td>{g.top.map(([i, n]) => `${i} (${n})`).join(' · ') || '—'}</td></tr>
                    ))}</tbody>
                  </table></div>
                )}
                {google.worst.length > 0 && (
                  <div className="ov-list">
                    {google.worst.map((r) => (
                      <div key={r.id} className="ov-li">
                        <span className="ov-star">{r.stars} ★</span>
                        <div><b>{r.customer || 'Khách'}</b> <span className="mem-caption">· {vnDate(r.review_date)}</span><div className="ov-clip">{r.content || '—'}</div></div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </Card>

          <Card title="Đánh giá food app" tag={<span className="mem-tag ov-tag">Đang cải tạo</span>}>
            <div className="ov-wait">
              <b>Mục này đang chờ cải tạo hệ thống</b>
              <span>Đánh giá ShopeeFood, GrabFood, Be, Xanh SM sẽ hiện ở đây khi làm xong.</span>
            </div>
          </Card>
        </div>
      )}
    </div>
  )
}
