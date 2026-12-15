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
import { chLabel, googleTrend } from './AppReviews'
import { summarize } from './CustomerReviews'

const SRCS: [string, string][] = [['cash', 'Tiền mặt'], ['momo', 'MoMo'], ['transfer', 'Chuyển khoản'], ['grab', 'Grab'], ['shopee', 'ShopeeFood'], ['be', 'Be'], ['gsm', 'Xanh SM']]
const LOOKBACK = 45
const DEFAULT_KWH_PRICE = 3870
const netOf = (v?: SlipSales) => (v ? v.gross - v.discount - v.commission : 0)
const expectedOf = (c: ShiftClose, l: ShiftLine) =>
  l.src === 'cash' ? l.pos - c.expenses.reduce((s, x) => s + x.amount, 0) + c.other_income.reduce((s, x) => s + x.amount, 0) : l.pos
const cashOf = (c: ShiftClose) => c.lines.find((x) => x.src === 'cash')?.actual ?? Math.max(0, c.cash_count - c.open_float)
const nfW = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const nf1 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 })

/** Một hàng ô số: nhãn nhỏ phía trên, số đậm phía dưới (dùng lại kiểu .ut-sum của Điện nước). */
function Kpis({ items }: { items: [string, ReactNode, string?, boolean?][] }) {
  return (
    <div className="ut-sum ss-sum">
      {items.map(([label, v, sub, bad]) => <div key={label}><span>{label}</span><b className={bad ? 'cf-bad' : undefined}>{v}</b>{sub && <small>{sub}</small>}</div>)}
    </div>
  )
}

function Card({ title, more, children }: { title: string; more?: () => void; children: ReactNode }) {
  return (
    <div className="mem-card stack">
      <div className="spread">
        <div className="section-title">{title}</div>
        {more && <button className="mem-btn mem-btn-sm" onClick={more}>Xem chi tiết</button>}
      </div>
      {children}
    </div>
  )
}

/** Tổng quan báo cáo của cửa hàng trong khoảng ngày: doanh thu, quỹ tiền mặt, đánh giá, điện nước. */
export default function StoreSummary({ range }: { range: Range }) {
  const { branchId, can } = useAuth()
  const navigate = useNavigate()
  const now = today()
  const to = range.to > now ? now : range.to
  const back = addDays(now, -LOOKBACK)
  const shiftFrom = range.from < back ? range.from : back
  const seeSales = can('store.close|store.revenue|store.view')
  const seeCash = can('store.close|store.cash|store.view')
  const seeReview = can('store.review|store.view')
  const seeUtility = can('store.utility|store.view')

  const shifts = useAsync(() => (seeSales || seeCash ? listShiftCloses(branchId, shiftFrom, now) : Promise.resolve([] as ShiftClose[])), [branchId, shiftFrom, now])
  const slips = useAsync(() => (seeCash ? listHandovers(branchId) : Promise.resolve([] as CashHandover[])), [branchId])
  const custs = useAsync(() => (seeReview ? listCustomerReviews(branchId, range.from, to) : Promise.resolve([])), [branchId, range.from, to])
  const cs = useMemo(() => summarize(custs.data ?? []), [custs.data])
  const reviews = useAsync(() => (seeReview ? listAppReviews(branchId, range.from, to) : Promise.resolve([])), [branchId, range.from, to])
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
    const rows = SRCS.filter(([k]) => by.has(k)).map(([k, label]) => ({ k, label, ...by.get(k)! }))
    const sum = rows.reduce((s, r) => ({ pos: s.pos + r.pos, actual: s.actual + r.actual, diff: s.diff + r.diff }), { pos: 0, actual: 0, diff: 0 })
    return { count: list.length, net, bills, rows, sum }
  }, [shifts.data, range.from, to])

  const cash = useMemo(() => {
    const all = shifts.data ?? []
    const live = (slips.data ?? []).filter((h) => h.status !== 'cancelled')
    const gone = (b: string, d: string) => live.some((h) => h.branch_id === b && h.period_from <= d && d <= h.period_to && (h.status === 'handed' || h.status === 'received'))
    let inRange = 0, paid = 0, unpaid = 0, latest = '', float = 0
    const floats = new Map<string, { k: string; v: number }>()
    for (const c of all) {
      const v = cashOf(c)
      const out = gone(c.branch_id, c.close_date)
      if (c.close_date >= range.from && c.close_date <= to) { inRange += v; if (out) paid += v }
      if (c.close_date >= back && !out) unpaid += v
      if (c.close_date > latest) latest = c.close_date
      const k = `${c.close_date}${c.shift === 'evening' ? 1 : 0}`
      const f = floats.get(c.branch_id)
      if (!f || k > f.k) floats.set(c.branch_id, { k, v: c.open_float })
    }
    for (const f of floats.values()) float += f.v
    const waiting = live.filter((h) => h.status === 'handed').reduce((s, h) => s + h.amount, 0)
    return { inRange, paid, unpaid, latest, float, waiting }
  }, [shifts.data, slips.data, range.from, to, back])

  const rv = useMemo(() => {
    const list = reviews.data ?? []
    const by = new Map<string, { good: number; bad: number; inc: number }>()
    for (const r of list) {
      const v = by.get(r.channel) ?? { good: 0, bad: 0, inc: 0 }
      v.good += r.good_count; v.bad += r.bad_count; if (r.incident.trim()) v.inc += 1
      by.set(r.channel, v)
    }
    const rows = [...by.entries()].map(([ch, v]) => ({ ch, ...v }))
    const sum = rows.reduce((s, r) => ({ good: s.good + r.good, bad: s.bad + r.bad, inc: s.inc + r.inc }), { good: 0, bad: 0, inc: 0 })
    return { rows, sum, days: new Set(list.map((r) => r.review_date)).size, google: googleTrend(list) }
  }, [reviews.data])

  const ut = useMemo(() => {
    const rows = meters.data ?? []
    const branches = [...new Set(rows.map((r) => r.branch_id))]
    const ym = to.slice(0, 7)
    const one = (k: 'electric' | 'water') => {
      let used = 0, days = 0, cost: number | null = 0
      for (const b of branches) {
        const rs = rows.filter((r) => r.branch_id === b).map((r) => ({ date: r.read_date, value: r[k] }))
        const du = dailyUse(rs).filter((x) => x.date >= range.from && x.date <= to)
        const u = du.reduce((s, x) => s + x.use, 0)
        used += u; days = Math.max(days, du.reduce((s, x) => s + x.days, 0))
        // đơn giá theo hóa đơn gần nhất trước tháng của ngày cuối (đã gồm VAT), như tab Điện nước
        const bill = (bills.data ?? []).filter((x) => x.branch_id === b && x.month < ym && (k === 'electric' ? (x.kwh ?? 0) > 0 && (x.electric_cost ?? 0) > 0 : (x.m3 ?? 0) > 0 && (x.water_cost ?? 0) > 0))
          .sort((a, c) => (a.month < c.month ? 1 : -1))[0]
        const price = bill ? (k === 'electric' ? (bill.electric_cost as number) / (bill.kwh as number) : (bill.water_cost as number) / (bill.m3 as number)) : k === 'electric' ? DEFAULT_KWH_PRICE : null
        cost = cost === null || price === null ? (u ? null : cost) : cost + u * price
      }
      return { used, perDay: days ? used / days : 0, cost }
    }
    return { electric: one('electric'), water: one('water') }
  }, [meters.data, bills.data, range.from, to])

  const state = (a: { loading: boolean; error: unknown; reload: () => void }) => (a.loading ? <Loading /> : a.error ? <ErrorBox error={a.error} retry={a.reload} /> : null)

  return (
    <div className="stack">
      {seeSales && (
        <Card title="Doanh thu" more={can('store.close') ? go('/store/sales', 'close') : undefined}>
          {state(shifts) ?? (!sales.count ? <p className="mem-caption">Chưa có ca nào đã chốt trong khoảng này.</p> : (
            <>
              <Kpis items={[
                ['Doanh thu net', money(sales.net), `${sales.count} ca đã chốt`],
                ['Số hóa đơn', num(sales.bills)],
                ['TB / hóa đơn', sales.bills ? money(sales.net / sales.bills) : '—'],
                ['Thực thu', money(sales.sum.actual)],
                ['Chênh lệch', sales.sum.diff ? num(sales.sum.diff) : '—', undefined, !!sales.sum.diff],
              ]} />
              <div className="table-wrap"><table className="tbl keep cf-tbl cf-center ss-tbl">
                <thead><tr><th>Phương thức</th><th>Phải thu</th><th>Thực thu</th><th>Chênh lệch</th></tr></thead>
                <tbody>{sales.rows.map((r) => (
                  <tr key={r.k}><td>{r.label}</td><td className="num">{num(r.pos)}</td><td className="num">{num(r.actual)}</td><td className={`num ${r.diff ? 'cf-bad' : ''}`}>{r.diff ? num(r.diff) : '—'}</td></tr>
                ))}</tbody>
                <tfoot><tr><th>Tổng</th><th>{num(sales.sum.pos)}</th><th>{num(sales.sum.actual)}</th><th>{sales.sum.diff ? num(sales.sum.diff) : '—'}</th></tr></tfoot>
              </table></div>
            </>
          ))}
        </Card>
      )}

      {seeCash && (
        <Card title="Sổ quỹ tiền mặt" more={go('/store/sales', 'cash')}>
          {state(shifts) ?? state(slips) ?? (
            <Kpis items={[
              ['Tiền mặt thu', money(cash.inRange), 'trong khoảng đang xem'],
              ['Đã nộp', money(cash.paid), cash.waiting ? `${num(cash.waiting)} chờ QLVH nộp` : undefined],
              ['Chưa nộp', money(cash.unpaid), cash.latest ? `đến ca ${vnDate(cash.latest)}` : undefined],
              ['Tiền két', money(cash.float), 'tiền lẻ đầu ca gần nhất'],
            ]} />
          )}
        </Card>
      )}

      {seeReview && (
        <Card title="Đánh giá food app & Google" more={go('/store/reviews', 'review')}>
          {state(reviews) ?? (!rv.rows.length ? <p className="mem-caption">Chưa ghi đánh giá nào trong khoảng này.</p> : (
            <>
              <Kpis items={[
                ['Đánh giá tốt', num(rv.sum.good)],
                ['Từ 3 sao trở xuống', num(rv.sum.bad), undefined, rv.sum.bad > 0],
                ['Sự cố', num(rv.sum.inc), undefined, rv.sum.inc > 0],
                ['Ngày đã ghi', num(rv.days)],
                ...(rv.google?.rating != null ? [['Điểm Google', `${rv.google.rating.toFixed(1).replace('.', ',')} ★`, rv.google.total != null ? `${num(rv.google.total)} đánh giá${rv.google.added ? ` (+${num(rv.google.added)})` : ''}` : undefined] as [string, string, string | undefined]] : []),
              ]} />
              <div className="table-wrap"><table className="tbl keep cf-tbl cf-center ss-tbl">
                <thead><tr><th>Kênh</th><th>Tốt</th><th>Từ 3 sao trở xuống</th><th>Sự cố</th></tr></thead>
                <tbody>{rv.rows.map((r) => (
                  <tr key={r.ch}><td>{chLabel(r.ch)}</td><td className="num">{num(r.good)}</td><td className={`num ${r.bad ? 'cf-bad' : ''}`}>{num(r.bad)}</td><td className={`num ${r.inc ? 'cf-bad' : ''}`}>{num(r.inc)}</td></tr>
                ))}</tbody>
              </table></div>
            </>
          ))}
        </Card>
      )}

      {seeReview && (
        <Card title="Vấn đề từ đánh giá khách" more={go('/store/reviews', 'customer')}>
          {state(custs) ?? (!cs.total ? <p className="mem-caption">Chưa ghi đánh giá khách nào trong khoảng này.</p> : (
            <>
              <Kpis items={[
                ['Đánh giá đã ghi', num(cs.total), `TB ${cs.avg.toFixed(1).replace('.', ',')} ★`],
                ['Chưa tốt (≤ 3 sao)', num(cs.bad), cs.total ? `${Math.round((cs.bad / cs.total) * 100)}%` : undefined, cs.bad > 0],
                ['Bị chê nhiều nhất', cs.worst ? cs.worst.label : '—', cs.worst ? `${cs.worst.count} đánh giá` : undefined],
              ]} />
              <div className="table-wrap"><table className="tbl keep cf-tbl cf-center ss-tbl">
                <thead><tr><th>Nhóm</th><th>Bị chê</th><th>Vấn đề hay gặp</th></tr></thead>
                <tbody>{cs.byGroup.map((g) => (
                  <tr key={g.key}><td>{g.label}</td><td className={`num ${g.count ? 'cf-bad' : ''}`}>{num(g.count)}</td><td>{g.top.map(([i, n]) => `${i} (${n})`).join(' · ') || '—'}</td></tr>
                ))}</tbody>
              </table></div>
            </>
          ))}
        </Card>
      )}

      {seeUtility && (
        <Card title="Điện nước" more={go('/store/utilities', 'utility')}>
          {state(meters) ?? (
            <div className="mem-grid-2">
              {([['electric', 'Điện', 'kWh'], ['water', 'Nước', 'm³']] as const).map(([k, label, unit]) => {
                const x = ut[k]
                const f = (n: number) => (k === 'electric' ? num(n) : nfW.format(n))
                return (
                  <div key={k} className="ss-ut">
                    <div className="spread"><b>{label}</b><span className="mem-caption">{unit}</span></div>
                    <Kpis items={[
                      ['Đã dùng', f(x.used)],
                      ['Bình quân / ngày', nf1.format(x.perDay)],
                      ['Thành tiền', x.cost === null ? '—' : money(x.cost), 'ước tính, gồm VAT'],
                    ]} />
                  </div>
                )
              })}
            </div>
          )}
        </Card>
      )}
    </div>
  )
}
