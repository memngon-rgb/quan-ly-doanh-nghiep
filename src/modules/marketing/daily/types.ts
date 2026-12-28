/**
 * HỢP ĐỒNG CHUNG cho Báo cáo kinh doanh ngày (Marketing).
 * Nguồn: iPOS D5 tự đổ về hằng sáng:
 *   fin_daily_channels (doanh thu thuần theo kênh/ngày/chi nhánh) = fin_daily_sales.revenue = tổng fin_item_sales.revenue
 *   fin_item_sales (theo món/kênh/ngày/chi nhánh; thường về trễ hơn kênh 1 ngày)
 * Doanh thu ở đây luôn là doanh thu THUẦN (net, sau chiết khấu sàn).
 * Mọi ngày dạng 'YYYY-MM-DD' theo giờ VN.
 */

/** Một dòng kênh bán của một chi nhánh trong một ngày (fin_daily_channels). */
export interface ChannelDay { branch_id: string; sale_date: string; channel: string; orders: number; net: number; gross: number }
/** Một dòng món của một chi nhánh, một kênh, một ngày (fin_item_sales). source = tên kênh thô như channel. */
export interface ItemDay { branch_id: string; sale_date: string; source: string; item_code: string; item_name: string | null; qty: number; revenue: number }

/** Sản phẩm mới cần đo hiệu quả (bảng mkt_product_launches). */
export interface Launch {
  /** item_codes rỗng = chưa gắn mã, chờ tự khớp theo tên khi món xuất hiện trên D5 (launchMatch.ts) */
  id: string; name: string; item_codes: string[]
  /** null = chưa biết, lấy ngày bán đầu tiên của mã khớp */
  launch_date: string | null
  /** Mục tiêu số phần/ngày và doanh thu/ngày (toàn hệ thống hoặc theo chi nhánh đang lọc), đều không bắt buộc */
  target_qty_per_day: number | null
  target_revenue_per_day?: number | null
  note: string; is_active: boolean
  created_at?: string
}

/** hours: dữ liệu theo giờ (có thể rỗng nếu chưa có) */
export interface DailyData { channels: ChannelDay[]; items: ItemDay[]; hours?: HourRow[] }

/* ---------------------------------------------------------------- report.ts */
export type Level = 'alarm' | 'watch' | 'ok' | 'good' | 'unknown'

/** So sánh một con số của ngày D với các mốc. */
export interface Compare {
  value: number
  prevDay: number | null          // D-1
  sameWeekdayLastWeek: number | null // D-7
  sameWeekdayAvg: number | null   // TB cùng thứ 4 tuần trước (D-7, -14, -21, -28), bỏ ngày không có số
  avg28: number | null            // TB 28 ngày trước D (D-28..D-1), bỏ ngày không có số
  pctVsSameWeekdayAvg: number | null // (value - sameWeekdayAvg) / sameWeekdayAvg
  z: number | null                // độ lệch chuẩn so với 8 ngày cùng thứ gần nhất trước D
  level: Level
}

export interface SegmentRow {
  key: string            // kênh đã gộp nhóm (vd "Grab") hoặc branch_id
  label: string
  net: Compare
  orders: Compare
  aov: number | null     // net / orders của ngày D
  share: number          // tỉ trọng net trong tổng bán lẻ ngày D (0..1)
  /** Đóng góp vào chênh lệch tổng so với TB cùng thứ: net.value - net.sameWeekdayAvg (VND) */
  contribution: number | null
}

export interface DayPoint { date: string; retail: number; b2b: number; orders: number; sameWeekdayAvg: number | null }

export interface Forecast {
  date: string           // D+1
  expected: number       // doanh thu bán lẻ dự kiến
  low: number; high: number
  basis: string          // giải thích ngắn cách tính, tiếng Việt
}

export interface DailyReport {
  date: string
  hasData: boolean
  retail: { net: Compare; orders: Compare; aov: Compare }   // bán lẻ = mọi kênh trừ B2B
  b2b: { net: number; orders: number; avg28: number | null }
  channels: SegmentRow[]  // đã gộp nhóm, sắp theo net giảm dần, không gồm B2B
  branches: SegmentRow[]  // key = branch_id, label = tên chi nhánh; chỉ bán lẻ
  series: DayPoint[]      // 28 ngày đến D (cũ → mới), để vẽ biểu đồ
  forecast: Forecast | null
}

/** report.ts export: buildDailyReport(data, date, branchNames) và channelGroup(raw) */
export type BuildDailyReport = (data: DailyData, date: string, branchNames: Map<string, string>) => DailyReport
export type ChannelGroup = (raw: string) => { key: string; label: string; isB2B: boolean }

/* -------------------------------------------------------------- products.ts */
export type ProductClass = 'core' | 'rising' | 'falling' | 'weak' | 'new' | 'normal'

export interface ProductRow {
  code: string; name: string
  qtyDay: number; revenueDay: number          // ngày D
  qty7: number; revenue7: number              // 7 ngày D-6..D
  /** TB 7 ngày của 4 tuần trước đó (D-34..D-7) / 4 */
  baseQty7: number | null; baseRevenue7: number | null
  pct7: number | null                         // (revenue7 - baseRevenue7) / baseRevenue7
  /** So với xu hướng chung của chuỗi: (1 + pct7) / (1 + chainPct7) - 1. Dùng để xếp tăng/giảm (chuỗi giảm 20% mà món giảm 5% là món đang khỏe) */
  rel7: number | null
  contribution7: number | null                // revenue7 - baseRevenue7
  share7: number                              // tỉ trọng doanh thu 7 ngày trong tổng bán lẻ 7 ngày
  cumShare: number                            // tỉ trọng cộng dồn khi xếp giảm dần (Pareto)
  firstSeen: string                           // ngày bán đầu tiên trong dữ liệu đã tải
  channelMix: { key: string; label: string; share: number }[] // theo doanh thu 7 ngày
  cls: ProductClass
}

export interface ProductReport {
  date: string            // ngày D thực sự dùng (có thể lùi 1 ngày nếu dữ liệu món chưa về)
  itemsLag: boolean       // true nếu dữ liệu món ngày D chưa về và đã lùi ngày
  /** Xu hướng chung: doanh thu 7 ngày / TB 7 ngày của 4 tuần trước − 1, chỉ tính các món có nền so sánh */
  chainPct7: number | null
  rows: ProductRow[]      // chỉ kênh bán lẻ, sắp theo revenue7 giảm dần
  top: ProductRow[]; rising: ProductRow[]; falling: ProductRow[]; weak: ProductRow[]; fresh: ProductRow[]
  /** Món đã ngưng bán (không bán phần nào STOP_DAYS ngày gần nhất): ẩn khỏi các danh sách trên */
  stopped: { code: string; name: string; lastSeen: string | null }[]
}

/** hit: ngày đó đạt mọi mục tiêu đã đặt (null = chưa đặt mục tiêu hoặc ngày chưa có số bán lẻ) */
export interface LaunchPoint { date: string; qty: number; revenue: number; attach: number | null; hit: boolean | null; /** ngày chưa có dữ liệu món nào từ D5 (khác với bán 0 phần) */ noData: boolean }
export interface LaunchResult {
  launch: Launch
  days: number                       // số ngày từ ngày ra mắt đến D (tính cả hai đầu)
  series: LaunchPoint[]              // từng ngày từ ngày ra mắt đến D
  qtyPerDayFirst7: number | null; qtyPerDayLast7: number | null
  revenueTotal: number; qtyTotal: number
  /** attach = số phần món mới / số đơn bán lẻ cùng ngày (cùng phạm vi chi nhánh) */
  attachFirst7: number | null; attachLast7: number | null
  shareLast7: number | null          // tỉ trọng doanh thu 7 ngày gần nhất
  rankLast7: number | null           // hạng theo doanh thu 7 ngày trong mọi món bán lẻ
  vsTarget: number | null            // qtyPerDayLast7 / target_qty_per_day
  revenuePerDayLast7: number | null
  vsTargetRevenue: number | null     // revenuePerDayLast7 / target_revenue_per_day
  /** Mức đạt chung = mục tiêu yếu nhất trong các mục tiêu đã đặt (null = chưa đặt mục tiêu) */
  vsTargetAll: number | null
  /** Số ngày đạt mục tiêu trong 7 ngày gần nhất có số / số ngày có số */
  hitDays7: number | null; days7: number
  /** TB doanh thu bán lẻ/ngày 28 ngày trước ra mắt và từ ngày ra mắt (chỉ để tham khảo, không phải nhân quả) */
  retailBefore: number | null; retailAfter: number | null
  verdict: 'effective' | 'watch' | 'weak' | 'too_early'
  reasons: string[]                  // lý do bằng tiếng Việt
}

/** products.ts export: buildProductReport(data, date) và evaluateLaunch(data, launch, date) */
export type BuildProductReport = (data: DailyData, date: string) => ProductReport
export type EvaluateLaunch = (data: DailyData, launch: Launch, date: string) => LaunchResult

/* -------------------------------------------------------------- insights.ts */
export interface Insight { level: Level; title: string; detail: string }
/** insights.ts export: buildInsights(report, products, launches) → các ý "Tập trung vào đâu", tối đa ~6, quan trọng nhất trước */
export type BuildInsights = (r: DailyReport, p: ProductReport, launches: LaunchResult[]) => Insight[]
/** insights.ts export: summaryText(...) → đoạn văn bản thuần để chép gửi Zalo */
export type SummaryText = (r: DailyReport, p: ProductReport, insights: Insight[]) => string

/* ================================================================
 * KỲ BÁO CÁO NGÀY / TUẦN / THÁNG (period.ts) và GIỜ BÁN (hours.ts)
 * ================================================================ */
export type Mode = 'day' | 'week' | 'month'

/**
 * Kỳ đang xem và kỳ so sánh.
 *  day  : from = to = D; prev = D-7 (cùng thứ tuần trước); avg = TB 4 ngày cùng thứ trước đó
 *  week : from = thứ Hai của tuần chứa D, to = D (tuần đang chạy chỉ tính đến D); prev = cùng các thứ tuần trước; avg = TB 4 tuần trước (cùng số ngày)
 *  month: from = ngày 1, to = D; prev = cùng khoảng ngày tháng trước (cắt theo số ngày của tháng trước); avg = TB 3 tháng trước (cùng khoảng ngày)
 */
export interface Period {
  mode: Mode; from: string; to: string; days: number
  label: string        // vd "Thứ 6 18/12", "Tuần 14/12–18/12", "Tháng 12/2026 (1–18)"
  prevFrom: string; prevTo: string; prevLabel: string  // vd "thứ 6 tuần trước", "tuần trước", "cùng kỳ tháng 11"
  avgLabel: string     // vd "TB 4 thứ 6", "TB 4 tuần", "TB 3 tháng"
}

export interface PeriodCompare {
  value: number
  prev: number | null; pctPrev: number | null
  avg: number | null; pctAvg: number | null
  level: Level         // theo pctAvg (ngày: như report.ts; tuần/tháng: báo động ≤ −15%, chú ý ≤ −7%, tốt ≥ +7%)
}

export interface PeriodSegment {
  key: string; label: string
  net: PeriodCompare
  orders: number; aov: number | null
  share: number                 // tỉ trọng doanh thu bán lẻ trong kỳ
  contribution: number | null   // net.value − net.avg (VND): kéo tổng lên/xuống bao nhiêu
  /** Chỉ có ở KÊNH: khi đó `net` đo bằng DOANH SỐ (giá bán, cột gross: trước khuyến mãi, hoa hồng app),
   *  `received` = thực nhận (net) trong kỳ, `feeRate` = 1 − thực nhận/doanh số (khuyến mãi + hoa hồng + thuế khấu trừ). */
  received?: number
  feeRate?: number | null
}

/** Biểu đồ so sánh theo thứ trong tuần: tuần chứa `to` so với tuần trước và TB 4 tuần trước. */
export interface WeekdayPoint { dow: number; label: string; date: string; cur: number | null; prev: number | null; avg: number | null }
/** Lũy kế doanh thu bán lẻ theo ngày trong tháng: tháng của `to` so với tháng trước. */
export interface CumPoint { day: number; cur: number | null; prev: number | null }
/** Tổng bán lẻ từng tuần (thứ Hai → Chủ nhật), 12 tuần gần nhất đến tuần chứa `to`. */
export interface WeekTotal { weekStart: string; label: string; retail: number; days: number; perDay: number }

export interface PeriodReport {
  period: Period
  hasData: boolean
  retail: { net: PeriodCompare; orders: PeriodCompare; aov: PeriodCompare }
  b2b: { net: number; orders: number }
  channels: PeriodSegment[]     // gộp nhóm bằng channelGroup, không gồm B2B, sắp theo net giảm dần
  branches: PeriodSegment[]     // chỉ chi nhánh còn hoạt động
  weekdays: WeekdayPoint[]      // 7 điểm T2..CN
  cumulative: CumPoint[]        // 1..số ngày của tháng chứa `to`
  weeks: WeekTotal[]
  /** Ngày trong kỳ (tuần/tháng) không có doanh thu nào: thường do file iPOS ngày đó lỗi/chưa về; tổng kỳ thiếu các ngày này */
  missingDays: string[]
  /** Dữ liệu đã gộp B2B như một kênh (nút "Gồm B2B") → 'Doanh thu'; chỉ bán lẻ → 'Bán lẻ' */
  revLabel: 'Doanh thu' | 'Bán lẻ'
}

/** Ý ngắn cho "Tập trung vào đâu": title ≤ ~60 ký tự, short ≤ ~90 ký tự (một dòng số liệu), detail cho ai bấm xem thêm. */
export interface ShortInsight { level: Level; title: string; short: string; detail: string }

/** period.ts export */
export type MakePeriod = (mode: Mode, date: string) => Period
export type BuildPeriodReport = (data: DailyData, mode: Mode, date: string, branchNames: Map<string, string>) => PeriodReport
/** Sản phẩm theo kỳ. Ở kỳ tuần/tháng: qty7/revenue7 = tổng trong kỳ, baseQty7/baseRevenue7 = kỳ trước (prevFrom..prevTo), pct7/rel7 tính theo đó.
 *  Kỳ ngày: giữ cách của buildProductReport (7 ngày đến D so TB 4 tuần). */
export type BuildPeriodProducts = (data: DailyData, period: Period) => ProductReport
/** Tối đa 4 ý, quan trọng nhất trước. */
export type BuildShortInsights = (r: PeriodReport, p: ProductReport, launches: LaunchResult[], hours: HourReport | null) => ShortInsight[]

/* ---------------------------------------------------------------- hours.ts */
/** Doanh thu theo giờ (bảng fin_hourly_sales, từ cột giờ của hoá đơn trong file D5). hour = 0..23 theo giờ VN. */
export interface HourRow { branch_id: string; sale_date: string; hour: number; channel: string; orders: number; net: number }

export interface HourPoint {
  hour: number
  cur: number          // TB doanh thu bán lẻ mỗi ngày ở giờ này trong kỳ
  prev: number | null  // TB mỗi ngày ở giờ này trong kỳ so sánh (prevFrom..prevTo)
  curOrders: number    // TB số đơn mỗi ngày
  prevOrders: number | null
  aov: number | null   // doanh thu / đơn ở giờ này trong kỳ (null = không có đơn)
  share: number        // tỉ trọng doanh thu của giờ này trong kỳ
}
export interface HeatCell { dow: number; hour: number; avg: number }  // dow 1=T2..7=CN; TB doanh thu bán lẻ của ô trong 28 ngày đến `to`
export interface HourReport {
  hasData: boolean
  days: number                         // số ngày có dữ liệu giờ trong kỳ
  prevDays: number                     // số ngày có dữ liệu giờ trong kỳ so sánh (0 = chưa so được)
  /** Ngày trong kỳ CÓ doanh thu (kể cả chỉ một chi nhánh) nhưng chưa có số theo giờ; khác với ngày bán 0 đồng */
  missingDays: string[]
  /** Tổng bán lẻ TB mỗi ngày của kỳ (mọi giờ, kể cả giờ ngoài firstHour..lastHour) */
  total: { cur: number; prev: number | null; orders: number; prevOrders: number | null; aov: number | null }
  firstHour: number; lastHour: number  // khoảng giờ có bán (để vẽ gọn)
  points: HourPoint[]                  // firstHour..lastHour
  peaks: { hour: number; share: number }[]   // 3 giờ cao điểm nhất
  heat: HeatCell[]; heatMax: number
  /** Thay đổi lớn nhất theo khung giờ so với kỳ trước (khung = sáng 6–10, trưa 10–14, chiều 14–17, tối 17–22) */
  slots: { key: string; label: string; cur: number; prev: number | null; pct: number | null }[]
  /** Giờ × kênh (đã gộp nhóm) và giờ × chi nhánh (key = branch_id), xếp theo doanh thu giảm dần */
  channels: HourSplit[]; branches: HourSplit[]
}
/** Một kênh / chi nhánh tách theo giờ. byHour[0..23] = TB doanh thu bán lẻ mỗi ngày trong kỳ. */
export interface HourSplit { key: string; label: string; total: number; byHour: number[]; peak: number | null }
/** hours.ts export. channels: để biết ngày nào có doanh thu mà thiếu số giờ */
export type BuildHourReport = (hours: HourRow[], period: Period, channels: ChannelDay[], branchNames: Map<string, string>) => HourReport

/* ================================================================ SOCIAL ↔ DOANH THU */

/** Một bài đăng social (bảng mkt_social_posts). views = lượt xem video / lượt hiển thị (ảnh, album). null = chưa có số. */
export interface SocialPost {
  id?: string
  post_date: string            // yyyy-mm-dd (giờ VN)
  platform: string             // 'Facebook' | 'Instagram' | 'TikTok' | 'Threads' | ...
  format: string               // 'Reel' | 'Video' | 'Album' | 'Ảnh' | 'Bài' ...
  url: string | null
  title: string
  views: number | null; likes: number | null; shares: number | null; saves: number | null; comments: number | null
}

export type PostVerdict = 'good' | 'ok' | 'weak' | 'unknown'
export interface SocialPostRow {
  post: SocialPost
  engagement: number                 // like + share + lưu + bình luận (ô trống = 0)
  /** view so với trung vị view cùng nền tảng + định dạng trong 90 ngày đến `to` */
  viewsVsMedian: number | null
  verdict: PostVerdict               // good: ≥1,5× trung vị · weak: ≤0,5× · ok: ở giữa · unknown: thiếu số / <5 bài so sánh
  /** Doanh thu bán lẻ D+1..D+3 so với đúng 3 ngày đó tuần trước (TƯƠNG QUAN, không phải nhân quả); null nếu chưa đủ ngày */
  revLift3: number | null
}
export interface SocialPlatformRow {
  platform: string
  posts: number; views: number; engagement: number
  prevPosts: number; prevViews: number
  pctViews: number | null            // so kỳ trước (cùng độ dài)
  level: Level                       // theo pctViews: alarm ≤ −40%, watch ≤ −20%, good ≥ +20% (social dao động mạnh hơn doanh thu)
}
/** posts/views/engagement = null: tuần nằm ngoài khoảng có số social (chưa nhập), KHÁC với 0 bài. */
export interface SocialWeek { weekStart: string; label: string; posts: number | null; views: number | null; engagement: number | null; retail: number; retailDays: number }
export interface SocialReport {
  hasData: boolean
  firstPost: string | null; lastPost: string | null   // khoảng ngày có số social (toàn bộ dữ liệu đã nạp)
  period: { posts: number; views: number; engagement: number; prevPosts: number; prevViews: number; prevEngagement: number; pctViews: number | null; pctPosts: number | null; level: Level }
  retailPct: number | null           // bán lẻ kỳ này so kỳ trước (để đặt cạnh social)
  platforms: SocialPlatformRow[]     // xếp theo views giảm dần
  weeks: SocialWeek[]                // 12 tuần đến tuần chứa period.to, có cả tuần không có bài (views 0) nếu nằm trong khoảng có số social
  posts: SocialPostRow[]             // bài trong kỳ, xếp theo views giảm dần
  /** Tương quan view/ngày với % doanh thu bán lẻ so cùng thứ tuần trước, trễ 0..3 ngày, trên mọi ngày có cả hai số */
  corr: { lag: number; r: number | null; n: number }[]
  /** Kết luận 1 câu, ví dụ "Chưa thấy view đi cùng doanh thu (r cao nhất 0,23, 25 ngày)" */
  verdict: string
}
export type BuildSocialReport = (posts: SocialPost[], channels: ChannelDay[], period: Period) => SocialReport
