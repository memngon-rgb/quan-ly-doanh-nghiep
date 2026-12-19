/**
 * Luật thuần cho dữ liệu đồng bộ từ iPOS Inventory (bảng inv_*). Không gọi mạng.
 * Nguyên tắc: cost món = giá vốn Inventory (avg_price) — không tự tính lại để hai nơi luôn khớp.
 * Phần "dự báo" chỉ là ước tính từ giá nhập mới, luôn ghi rõ là dự báo.
 */

export interface PurchaseLine {
  line_key: string
  gr_id: string
  gr_date: string
  warehouse_id: string | null
  supplier_name: string | null
  item_id: string
  item_name: string | null
  item_class?: string | null
  main_unit: string | null
  main_qty: number | null
  main_price: number | null
  amount: number | null
}

export interface CostRow {
  month: string
  warehouse_id: string
  item_id: string
  item_name: string | null
  unit: string | null
  avg_price: number | null
  source: string | null
  computed_at: string | null
}

export interface RecipeLine { id: string; name: string; unit: string; qty: number }
export interface Recipe {
  recipe_id: string
  code: string | null
  item_id: string
  item_name: string | null
  unit: string | null
  channel: string | null
  from_date: string | null
  warehouses: string[]
  active: boolean
  lines: RecipeLine[]
  ivt_created_at: string | null
  ivt_updated_at: string | null
}

/** Kho Inventory → tên ngắn hiển thị */
export const WAREHOUSES: { id: string; name: string }[] = [
  { id: 'KBTT', name: 'Bếp TT' },
  { id: 'X55DRP288PVX', name: 'Cửu Long' },
  { id: 'Z16KG3GLLQ9X', name: 'Thảo Điền' },
  { id: 'X3KQ24248J2X', name: 'Nguyễn Trãi' },
]

/** Mã hàng mua cần theo dõi giá (NVL, gia vị, vật tư tiêu hao, bao bì) */
export const TRACKED = /^(NVL|GIAVI|VTTH|BTP|VTH)/
export const ALERT_PCT = 0.05

// ---------- Quy đổi đơn vị đơn giản (g/kg, ml/lít); khác loại thì không quy đổi
function unitBase(u: string | null | undefined): { base: string; f: number } | null {
  const s = (u ?? '').trim().toLowerCase()
  if (!s) return null
  if (['g', 'gr', 'gram', 'gam'].includes(s)) return { base: 'g', f: 1 }
  if (['kg', 'kí', 'ký', 'kilogram'].includes(s)) return { base: 'g', f: 1000 }
  if (['ml', 'mililit', 'mililít'].includes(s)) return { base: 'ml', f: 1 }
  if (['l', 'lít', 'lit', 'lit.', 'liter'].includes(s)) return { base: 'ml', f: 1000 }
  return { base: s, f: 1 }
}
/** Hệ số đổi 1 `from` ra `to`; null nếu không đổi được */
export function convFactor(from: string | null | undefined, to: string | null | undefined): number | null {
  const a = unitBase(from), b = unitBase(to)
  if (!a || !b || a.base !== b.base) return null
  return a.f / b.f
}

// ---------- Giá nhập theo đợt
export interface Batch { gr_id: string; date: string; price: number; qty: number; supplier: string; warehouse: string }
export interface PriceChange {
  item_id: string
  item_name: string
  unit: string
  last: Batch
  prev: Batch | null
  first: Batch
  pct: number | null // so với đợt trước
  batches: number
  cls: string | null // loại hàng Inventory
}

/** Gộp dòng cùng phiếu thành một đợt (giá bình quân theo lượng), rồi so đợt cuối với đợt trước */
export function priceChanges(lines: PurchaseLine[], all = false): PriceChange[] {
  const cls = new Map<string, string>()
  for (const l of lines) if (l.item_class) cls.set(l.item_id, l.item_class)
  const byItem = new Map<string, Map<string, { date: string; amt: number; qty: number; supplier: string; warehouse: string; name: string; unit: string }>>()
  for (const l of lines) {
    if ((!all && !TRACKED.test(l.item_id)) || !l.main_qty || l.main_price == null) continue
    const m = byItem.get(l.item_id) ?? new Map()
    const b = m.get(l.gr_id) ?? { date: l.gr_date, amt: 0, qty: 0, supplier: l.supplier_name ?? '', warehouse: l.warehouse_id ?? '', name: l.item_name ?? '', unit: l.main_unit ?? '' }
    b.amt += Number(l.main_price) * Number(l.main_qty)
    b.qty += Number(l.main_qty)
    m.set(l.gr_id, b)
    byItem.set(l.item_id, m)
  }
  const out: PriceChange[] = []
  for (const [item_id, m] of byItem) {
    const bs = [...m.entries()]
      .map(([gr_id, b]) => ({ gr_id, date: b.date, price: b.qty ? b.amt / b.qty : 0, qty: b.qty, supplier: b.supplier, warehouse: b.warehouse, name: b.name, unit: b.unit }))
      .filter((b) => b.price > 0)
      .sort((a, b) => a.date.localeCompare(b.date) || a.gr_id.localeCompare(b.gr_id))
    if (!bs.length) continue
    const last = bs[bs.length - 1]
    const prev = bs.length > 1 ? bs[bs.length - 2] : null
    out.push({
      item_id, item_name: last.name, unit: last.unit, last, prev, first: bs[0], batches: bs.length, cls: cls.get(item_id) ?? null,
      pct: prev && prev.price ? last.price / prev.price - 1 : null,
    })
  }
  return out
}

// ---------- Món bị ảnh hưởng và dự báo chênh cost/phần
export interface Impact {
  recipe: Recipe
  delta: number | null // chênh cost / 1 ĐVT của món (dự báo); null = không quy đổi được đơn vị
  via: string[] // đi qua bán thành phẩm nào
}

/**
 * Lan truyền mức đổi giá của một NVL (đ / ĐVT chính) lên mọi công thức dùng nó, trực tiếp hoặc qua bán thành phẩm.
 * Công thức định lượng cho 1 ĐVT của món (BTP tính theo ĐVT của BTP rồi quy đổi khi món dùng).
 */
export function impactOf(itemId: string, unit: string, dPrice: number, recipes: Recipe[]): Impact[] {
  const active = recipes.filter((r) => r.active)
  const usedBy = new Map<string, Recipe[]>()
  for (const r of active) for (const l of r.lines) {
    const a = usedBy.get(l.id) ?? []
    a.push(r)
    usedBy.set(l.id, a)
  }
  // delta theo item (đ / ĐVT của item); item = NVL gốc hoặc BTP
  const res = new Map<string, Impact>()
  const queue: { id: string; unit: string; d: number | null; via: string[] }[] = [{ id: itemId, unit, d: dPrice, via: [] }]
  const seen = new Set<string>()
  while (queue.length) {
    const cur = queue.shift()!
    for (const r of usedBy.get(cur.id) ?? []) {
      const line = r.lines.find((l) => l.id === cur.id)!
      const f = convFactor(line.unit, cur.unit)
      const d = cur.d == null || f == null ? null : Number(line.qty) * f * cur.d
      const prevImp = res.get(r.recipe_id)
      const merged = prevImp ? (prevImp.delta == null || d == null ? null : prevImp.delta + d) : d
      res.set(r.recipe_id, { recipe: r, delta: merged, via: cur.via })
      const key = r.item_id + '|' + cur.id
      if (!seen.has(key) && usedBy.has(r.item_id)) {
        seen.add(key)
        // BTP: cost của 1 ĐVT BTP đổi d → các công thức dùng BTP này đổi theo
        queue.push({ id: r.item_id, unit: r.unit ?? '', d, via: [...cur.via, r.item_name ?? r.item_id] })
      }
    }
  }
  return [...res.values()]
}

/** Chỉ giữ món bán (không phải bán thành phẩm dùng trong công thức khác) */
export function dishImpacts(imps: Impact[], recipes: Recipe[]): Impact[] {
  const usedAsComponent = new Set<string>()
  for (const r of recipes) if (r.active) for (const l of r.lines) usedAsComponent.add(l.id)
  return imps.filter((i) => !usedAsComponent.has(i.recipe.item_id) && !/^BTP/.test(i.recipe.item_id))
}

// ---------- Cost món theo kho (giá vốn Inventory)
export interface CostLine {
  item_id: string
  item_name: string
  unit: string
  kind: 'mon' | 'btp' | 'nvl'
  byWh: Record<string, number | null>
  prevByWh: Record<string, number | null>
  avg: number | null
  prevAvg: number | null
  pct: number | null
}

const mean = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x != null && x > 0)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}

export function costTable(rows: CostRow[], month: string, prevMonth: string | null): CostLine[] {
  const m = new Map<string, CostLine>()
  for (const r of rows) {
    if (r.month !== month && r.month !== prevMonth) continue
    const cur = m.get(r.item_id) ?? {
      item_id: r.item_id, item_name: r.item_name ?? r.item_id, unit: r.unit ?? '',
      kind: /^BTP/.test(r.item_id) ? 'btp' : r.source === 'RECIPE' ? 'mon' : 'nvl',
      byWh: {}, prevByWh: {}, avg: null, prevAvg: null, pct: null,
    } as CostLine
    const v = r.avg_price == null ? null : Number(r.avg_price)
    if (r.month === month) {
      cur.byWh[r.warehouse_id] = v
      if (r.source === 'RECIPE' && cur.kind === 'nvl') cur.kind = 'mon'
      if (r.item_name) cur.item_name = r.item_name
    } else cur.prevByWh[r.warehouse_id] = v
    m.set(r.item_id, cur)
  }
  const out: CostLine[] = []
  for (const c of m.values()) {
    if (!Object.keys(c.byWh).length) continue
    c.avg = mean(Object.values(c.byWh))
    // so cùng kho với tháng trước để không lệch vì kho có/không có
    const pairs = Object.keys(c.byWh).filter((w) => (c.byWh[w] ?? 0) > 0 && (c.prevByWh[w] ?? 0) > 0)
    c.prevAvg = mean(Object.values(c.prevByWh))
    if (pairs.length) {
      const now = mean(pairs.map((w) => c.byWh[w]))!
      const before = mean(pairs.map((w) => c.prevByWh[w]))!
      c.pct = before ? now / before - 1 : null
    }
    out.push(c)
  }
  return out
}

// ---------- Tóm tắt cho skill (chữ, không gồm số liệu thật trong mã)
export function summaryText(changes: PriceChange[], recipes: Recipe[], sinceIso: string): string[] {
  const out: string[] = []
  const ups = changes
    .filter((c) => c.pct != null && c.pct >= ALERT_PCT && c.last.date >= sinceIso)
    .sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0))
  for (const c of ups) {
    const dishes = dishImpacts(impactOf(c.item_id, c.unit, c.last.price - (c.prev?.price ?? c.last.price), recipes), recipes)
    const top = dishes.filter((d) => d.delta != null).sort((a, b) => (b.delta ?? 0) - (a.delta ?? 0)).slice(0, 3)
    out.push(
      `${c.item_name} +${Math.round((c.pct ?? 0) * 1000) / 10}% (${Math.round(c.prev!.price * 100) / 100} → ${Math.round(c.last.price * 100) / 100}đ/${c.unit}), ` +
        `${dishes.length} món dùng` + (top.length ? `; dự báo cost/phần: ${top.map((d) => `${d.recipe.item_name}${d.recipe.channel ? ' ' + d.recipe.channel : ''} +${Math.round(d.delta!)}đ`).join(', ')}` : ''),
    )
  }
  return out
}

/** Các đợt nhập của một mặt hàng (gộp theo phiếu, giá bình quân theo lượng), mới nhất trước */
export function batchesOf(lines: PurchaseLine[], itemId: string): Batch[] {
  const m = new Map<string, { date: string; amt: number; qty: number; supplier: string; warehouse: string }>()
  for (const l of lines) {
    if (l.item_id !== itemId || !l.main_qty || l.main_price == null) continue
    const b = m.get(l.gr_id) ?? { date: l.gr_date, amt: 0, qty: 0, supplier: l.supplier_name ?? '', warehouse: l.warehouse_id ?? '' }
    b.amt += Number(l.main_price) * Number(l.main_qty)
    b.qty += Number(l.main_qty)
    m.set(l.gr_id, b)
  }
  return [...m.entries()]
    .map(([gr_id, b]) => ({ gr_id, date: b.date, price: b.qty ? b.amt / b.qty : 0, qty: b.qty, supplier: b.supplier, warehouse: b.warehouse }))
    .filter((b) => b.price > 0)
    .sort((a, b) => b.date.localeCompare(a.date) || b.gr_id.localeCompare(a.gr_id))
}

/** Kho Inventory của một chi nhánh workspace (ghép theo tên) */
export function warehouseOfBranch(branchName: string | undefined): string | null {
  const s = (branchName ?? '').toLowerCase()
  if (s.includes('cửu long')) return 'X55DRP288PVX'
  if (s.includes('thảo điền')) return 'Z16KG3GLLQ9X'
  if (s.includes('nguyễn trãi')) return 'X3KQ24248J2X'
  return null
}

/** Chọn công thức hợp kênh bán: đúng kênh → công thức mọi kênh → công thức đầu tiên */
export function recipeFor(recipes: Recipe[], itemId: string, channel: string | null, warehouse: string | null): Recipe | null {
  const rs = recipes.filter((r) => r.active && r.item_id === itemId && (!warehouse || !r.warehouses.length || r.warehouses.includes(warehouse)))
  if (!rs.length) return null
  const ch = (channel ?? '').toUpperCase()
  return rs.find((r) => ch && (r.channel ?? '').toUpperCase() === ch) ?? rs.find((r) => !r.channel) ?? rs[0]
}

// ---------- Nhóm hàng theo loại hàng (item_class) trên Inventory
export type ItemGroup = 'nvl' | 'vtth' | 'hpvs' | 'ccdc' | 'ts' | 'khac'
export const ITEM_GROUPS: { id: ItemGroup; name: string }[] = [
  { id: 'nvl', name: 'Nguyên vật liệu' },
  { id: 'vtth', name: 'Vật tư tiêu hao' },
  { id: 'hpvs', name: 'Hoá phẩm vệ sinh' },
  { id: 'ccdc', name: 'Công cụ dụng cụ' },
  { id: 'ts', name: 'Tài sản' },
  { id: 'khac', name: 'Văn phòng phẩm, khác' },
]
/** Loại hàng Inventory → nhóm; không có loại hàng thì đoán theo đầu mã hàng */
export function itemGroup(cls: string | null | undefined, itemId = ''): ItemGroup {
  const c = (cls ?? '').toUpperCase().trim() || itemId.toUpperCase()
  if (/^(NVL|GIAVI|BTP|NGUYÊN VẬT LIỆU|BST)/.test(c)) return 'nvl'
  if (/^(VTTH|VẬT TƯ TIÊU HAO)/.test(c)) return 'vtth'
  if (/^HPVS/.test(c)) return 'hpvs'
  if (/^CCDC/.test(c)) return 'ccdc'
  if (/^(TSCD|NOITHAT|NỘI THẤT)/.test(c)) return 'ts'
  // loại hàng "TIỆC" trên Inventory: dụng cụ tiệc là công cụ, còn lại (NVL tiệc, bánh tiệc…) là nguyên vật liệu
  if (/^TIỆC/.test(c)) return /^DUNGCU/i.test(itemId) ? 'ccdc' : 'nvl'
  return 'khac'
}
/** Nhóm nhỏ trong nguyên vật liệu, để biết NVL dùng ở đâu */
export function nvlSubgroup(cls: string | null | undefined): string {
  const c = (cls ?? '').toUpperCase()
  if (c.startsWith('GIAVI')) return 'Gia vị'
  if (c === 'NVLBT_BM' || c === 'BTPBT_BM') return 'Bếp TT · mặn'
  if (c === 'NVLBT_BN') return 'Bếp TT · ngọt'
  if (c === 'NVLST_BAR') return 'Quầy nước'
  if (c === 'NVLST_BEP') return 'Bếp cửa hàng'
  if (/TIỆC/.test(c)) return 'Tiệc'
  return ''
}
/** Nhóm cho tồn kho: bán thành phẩm tách riêng, còn lại theo loại hàng */
export const STOCK_GROUPS: { id: ItemGroup | 'btp'; name: string }[] = [
  ITEM_GROUPS[0], { id: 'btp', name: 'Bán thành phẩm' }, ...ITEM_GROUPS.slice(1),
]
export function stockGroup(itemId: string, classes: Map<string, string>): ItemGroup | 'btp' {
  if (/^BTP/i.test(itemId)) return 'btp'
  return itemGroup(classes.get(itemId), itemId)
}

/** Ngày theo giờ Việt Nam (UTC+7) của một mốc giờ ISO */
export const vnDay = (iso: string) => (/T/.test(iso) ? new Date(+new Date(iso) + 7 * 3600e3).toISOString().slice(0, 10) : iso.slice(0, 10))

/** Một ngày có nhập của một mặt hàng: giá bình quân theo lượng của mọi phiếu trong ngày */
export interface DayBuy { price: number; qty: number; suppliers: string[]; pct: number | null }
export interface DailyRow {
  item_id: string
  item_name: string
  unit: string
  base: number | null // giá lần nhập cuối trước tháng
  days: Map<number, DayBuy> // ngày trong tháng (1–31)
  last: number | null // giá lần nhập cuối tính đến hết tháng
  pct: number | null // cuối tháng so đầu tháng
}

/** Giá nhập theo từng ngày của tháng ym ('YYYY-MM'), mỗi mặt hàng có nhập trong tháng là một dòng */
export function dailyPrices(lines: PurchaseLine[], ym: string, all = false): DailyRow[] {
  const byItem = new Map<string, { name: string; unit: string; byDay: Map<string, { amt: number; qty: number; sup: Set<string> }> }>()
  for (const l of lines) {
    if (!l.main_qty || l.main_price == null || Number(l.main_price) <= 0) continue
    const it = byItem.get(l.item_id) ?? { name: l.item_name ?? l.item_id, unit: l.main_unit ?? '', byDay: new Map() }
    const day = vnDay(l.gr_date)
    const b = it.byDay.get(day) ?? { amt: 0, qty: 0, sup: new Set<string>() }
    b.amt += Number(l.main_price) * Number(l.main_qty)
    b.qty += Number(l.main_qty)
    if (l.supplier_name) b.sup.add(l.supplier_name)
    it.byDay.set(day, b)
    byItem.set(l.item_id, it)
  }
  const out: DailyRow[] = []
  for (const [item_id, it] of byItem) {
    const sorted = [...it.byDay.entries()].filter(([d]) => d.slice(0, 7) <= ym).sort((a, b) => a[0].localeCompare(b[0]))
    const inMonth = sorted.filter(([d]) => d.startsWith(ym))
    if (!inMonth.length && (!all || !sorted.length)) continue
    const before = sorted.filter(([d]) => d < ym + '-01')
    const base = before.length ? before[before.length - 1][1].amt / before[before.length - 1][1].qty : null
    let prev = base
    const days = new Map<number, DayBuy>()
    for (const [d, b] of inMonth) {
      const price = b.amt / b.qty
      days.set(Number(d.slice(8, 10)), { price, qty: b.qty, suppliers: [...b.sup], pct: prev ? price / prev - 1 : null })
      prev = price
    }
    const last = prev
    out.push({ item_id, item_name: it.name, unit: it.unit, base, days, last, pct: base && last && inMonth.length ? last / base - 1 : null })
  }
  return out
}

/**
 * Nhóm hàng hoá chi tiết theo tên (Inventory không có cấp này): NVL chia gia vị, rau củ, thịt trứng…;
 * vật tư tiêu hao chia ly, hộp, túi… Thứ tự trong mảng là thứ tự hiện.
 */
const SUB_RULES: Record<string, [string, RegExp][]> = {
  nvl: [
    ['Hàng bán sẵn, thành phẩm nhập', /chả (cốm|mỡ|siêu)|chà bông|^hành phi|hành phi \d+ ?g|nem (giòn|xù|chua)|bánh mì|bánh giò|xôi (cốm|trắng|vàng)|khô bò|kẹo|muối tây ninh|tào phớ|sữa đậu nành nhập|xoài lắc|chè thanh sen|dừa thanh sen|^btp tương/i],
    ['Đồ uống, quầy nước', /trà|cà phê|syrup|sinh tố|sữa|đá viên|coca|pepsi|7up|sting|nước dừa|nước cốt mận|sấu|atiso|me chua|nha đam|mứt|tinh dầu|dầu chuối|đào ngâm|vải lon|mơ ngâm|hạt nổ|cốt dừa|dừa khô|vani|màu unicorn/i],
    ['Gia vị, nước chấm', /bột (ngọt|canh|nghệ|điều|tỏi|ngũ vị)|ngũ vị|hạt nêm|tiêu|muối|đường|mật ong|dầu|bơ tường an|nước mắm|nước màu|giấm|tương|chí chương|gia vị|hương thịt|enzyme|giòn dai|nhũ hoá|đạm đậu nành|xylose|biến tính|nước vôi|tỏi hạt sấy|muỗi đỏ/i],
    ['Thịt, trứng', /thịt|heo|ba rọi|nạc|sườn|gà|trứng|xương/i],
    ['Gạo, đậu, bột, đồ khô', /gạo|nếp|đậu (xanh|phộng|nành)|bột|miến|nấm|phù trúc|hạt điều|mè|vỏ bánh|bánh tráng|phô mai/i],
    ['Rau củ quả, trái cây', /hành|tỏi|sả|gừng|ớt|cà chua|khoai|cà rốt|dưa leo|đu đủ|củ|bắp|lá (dứa|sen|chuối)|chanh|nho|cam|xoài|mận|bông sen|dừa tươi|hạt sen|cốm tươi|rau/i],
    ['Nguyên liệu tiệc', /tiệc|hoa tươi/i],
  ],
  vtth: [
    ['Khác', /đá gel|lưỡi lam|cồn|gas|nhang|dao |cây lau|xịt/i],
    ['Đồng phục, bảo hộ', /áo|tạp dề|nón|khẩu trang|dây thun buộc/i],
    ['Muỗng, đũa, khăn giấy', /muỗng|đũa|tăm|khăn giấy|giấy rút|que xiên/i],
    ['Hộp, hũ, khay', /hộp|hũ|hủ|khay|chai|phễu|thùng xốp/i],
    ['Ly, nắp, ống hút', /^(ly|nắp)|ống hút|cup holder|lót ly/i],
    ['Túi, màng bọc, giấy gói', /túi|bao|màng|mảng|giấy nến|giấy chống/i],
  ],
}
/** Thứ tự các nhóm chi tiết của một nhóm lớn (cuối cùng là "Khác") */
export const subgroupOrder = (group: string) => [...(SUB_RULES[group] ?? []).map((r) => r[0]).filter((x) => x !== 'Khác'), 'Khác']
/** Nhóm chi tiết của một mặt hàng; null nếu nhóm lớn không chia nhỏ */
export function subgroupOf(group: string, name: string): string | null {
  const rules = SUB_RULES[group]
  if (!rules) return null
  for (const [label, re] of rules) if (re.test(name)) return label
  return 'Khác'
}
