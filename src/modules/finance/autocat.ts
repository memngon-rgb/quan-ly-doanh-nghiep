import { plain } from '../payables/logic'
import type { Partner, PartnerAccount, PayOrder } from '../payables/logic'
import type { Category, Tx } from './types'

export interface Suggestion {
  /** Tên danh mục gợi ý (khớp tên trong bảng danh mục) */
  cat: string
  /** high: chắc chắn; low: đoán, cần người xem lại */
  conf: 'high' | 'low'
  why: string
}

/** Danh mục gom các khoản chưa rõ, để người dùng tự phân loại sau */
export const UNCLASSIFIED = { expense: 'Chưa phân loại (chi)', income: 'Chưa phân loại (thu)' } as const

const NVL = 'Nguyên vật liệu'
// Danh mục "Đi chợ hằng ngày" đã gộp vào Nguyên vật liệu
const MARKET = 'Nguyên vật liệu'
const CCDC = 'Hóa phẩm, CCDC, văn phòng phẩm'
const SUPPLIES = 'Vật tư tiêu hao (bao bì, túi, giấy, ca đong)'
const SHIP = 'Ship, vận chuyển'
const SHIP_NCC = 'Ship nguyên vật liệu từ NCC'
const SHIP_EVENT = 'Chi phí sự kiện (ship, mua đồ, vật phẩm)'
const SHIP_HOTLINE = 'Ship hàng cho khách (hotline)'
const INTERNAL = 'Vận chuyển nội bộ (bếp - cửa hàng, thuê xe, lái xe)'

/** Danh mục theo nhóm của đối tác ở mục Chi phí vận hành */
const SUB_TO_CAT: Record<string, string> = {
  'Nhân sự': 'Lương nhân viên',
  'BHXH': 'BHXH công ty',
  'Mặt bằng': 'Thuê mặt bằng',
  'Bảo vệ': 'Lương bảo vệ, gửi xe',
  'Thuê thiết bị': 'Thuê máy rửa chén',
  'Thuê kho': 'Thuê kho lạnh',
  'Vận chuyển': INTERNAL,
}

type Rule = [RegExp, string, 'high' | 'low', string]
/** Đối tác vận hành nhận ra theo tên trong nội dung (khi sao kê chưa có số tài khoản) */
const NAME_RULES: Rule[] = [
  [/\bTTL\b/, 'Thuê máy rửa chén', 'high', 'Công ty TTL'],
  [/\bSGS\b|DICH VU BAO VE/, 'Lương bảo vệ, gửi xe', 'high', 'Dịch vụ bảo vệ SGS'],
  [/LANDSCAPE/, 'Thuê mặt bằng', 'high', 'Landscape (thuê mặt bằng, dịch vụ)'],
  [/KHO LANH/, 'Thuê kho lạnh', 'high', 'Kho lạnh'],
  [/TTCPSC/, 'Sửa chữa, bảo trì', 'high', 'Lệnh chi sửa chữa'],
  [/ATTP|ATVSTP|ATVC/, 'Giấy phép ATVSTP, khóa học', 'high', 'ATVSTP'],
  [/CTY TNHH IN |IN AN/, 'In ấn', 'high', 'In ấn'],
]

/** Luật theo nội dung (đã bỏ dấu, viết hoa). Luật đứng trước được ưu tiên */
const RULES: Rule[] = [
  [/BAO HIEM XA HOI|BHXH/, 'BHXH công ty', 'high', 'Có chữ BHXH'],
  [/LUONG|TAM UNG LUONG/, 'Lương nhân viên', 'high', 'Có chữ lương'],
  [/KHOAN VAY|TRA NO NGAN HANG|VPBANK|GFIN/, 'Trả vay ngân hàng', 'high', 'Khoản vay'],
  [/HOAN COC|DAT COC|THANH TOAN COC/, 'Đặt cọc, hoàn cọc', 'high', 'Cọc'],
  [/TIEN THUE LAI XE|THUE LAI XE|VAN CHUYEN|VANCHUYEN|XE VAN/, INTERNAL, 'high', 'Thuê xe, chuyển hàng'],
  [/GIA HAN TOKEN|VISNAM|PHAN MEM|HRM|IPOS|MISA|WIFI|INTERNET|FPT/, 'Phần mềm (kho, nhân sự, kế toán)', 'high', 'Phần mềm, token'],
  [/FACEBOOK|GOOGLE ADS|TIKTOK|META\b|QUANG CAO|\bADS\b/, 'Chạy quảng cáo nền tảng', 'high', 'Quảng cáo'],
  [/TIEN NUOC|TAM UNG TIEN NUOC/, 'Nước', 'low', 'Có thể là tạm ứng nhân sự'],
  [/TIEN DIEN|HOA DON DIEN/, 'Điện', 'low', 'Tiền điện'],
  [/TAM TRE|XIEN TRE/, SUPPLIES, 'high', 'Tăm tre, xiên tre'],
  [/MUA TUI|TUI ?RAC|TUI DONG|TUI NILON|TUI CHUOM/, SUPPLIES, 'high', 'Túi'],
  [/\bRAC\b/, 'Rác', 'high', 'Rác'],
  [/GIU XE|GUI XE/, 'Gửi xe', 'high', 'Gửi xe'],
  [/IN AN/, 'In ấn', 'high', 'In ấn'],
  [/DIET CHUOT/, 'Diệt chuột, vệ sinh', 'high', 'Diệt chuột'],
  [/NUOC UONG|DO CUNG|TEST MON/, 'Nước uống, đồ cúng, test món', 'high', 'Nước uống, đồ cúng'],
  [/HOAN TIEN|HUY BILL/, 'Hoàn tiền cho khách', 'high', 'Hoàn tiền'],
  [/PHI NOP TIEN|PHI NGAN HANG/, 'Phí ngân hàng', 'high', 'Phí ngân hàng'],
  [/\bSUA\b(\s+\d+)?\s+(QUAT|TU|MAY|BEP|DIEN|NUOC|ONG|CUA|BON|TL|TU LANH|XE)|SUA CHUA|BAO TRI/, 'Sửa chữa, bảo trì', 'high', 'Sửa đồ'],
  [/NHANG|\bHUONG\b.*CUNG|DO CUNG/, 'Nước uống, đồ cúng, test món', 'high', 'Nhang, đồ cúng'],
  [/THUNG CARTON|XIEN QUE|TUI PE|DAY THUN|MANG BOC|GIAY BAC/, SUPPLIES, 'high', 'Vật tư đóng gói'],
  [/KHAN LAU|\bRO\b|MUNG HAP|BAT LUA|CANH QUAT|ONG NUOC|CHOI|CAY LAU|GANG TAY|BAO TAY/, CCDC, 'high', 'Dụng cụ, hóa phẩm'],
  [/PHOTO|\bIN SO\b/, 'In ấn', 'high', 'Photo, in'],
  [/SO SACH|\bCKS\b|VAN PHONG PHAM/, CCDC, 'low', 'Văn phòng phẩm, giấy tờ kế toán'],
  [/SUA TUOI|BACH HOA XANH|\bBHX\b|CO\.?OP|WINMART/, MARKET, 'low', 'Mua lẻ ở siêu thị'],
  // Ship: tách theo mục đích. Thứ tự quan trọng (sự kiện, hotline, NCC, nội bộ trước ship chung)
  [/(SHIP|VAN CHUYEN).*SU KIEN|SU KIEN.*SHIP/, SHIP_EVENT, 'high', 'Ship cho sự kiện'],
  [/SHIP.*\bSK\b|\bDON SK\b/, SHIP_EVENT, 'high', 'Ship đơn sự kiện (SK)'],
  [/(SHIP|GRAB).*HOTLINE|HOTLINE.*SHIP/, SHIP_HOTLINE, 'high', 'Ship đơn hotline'],
  [/SHIP.*(DON (CL|TD|NT)\d+|HOA DON (CL|TD|NT)|B2B|MEAL ?BOX|LIVE SHOPEE)|PHI SHIP DON/, SHIP_HOTLINE, 'high', 'Ship đơn cho khách (hotline, B2B, mealbox)'],
  [/(SHIP|GIAO|LAY).*(NCC|NHA CUNG CAP)|\bVE NCC\b/, SHIP_NCC, 'high', 'Ship hàng của NCC'],
  [/(SHIP|GIAO|LAY|NHAN).*(TAO PHO|TAU HU|SUA DAU|NUOC LEO|THIT|\bRAU\b|\bNHO\b|THANH LONG|TRAI CAY|\bPHO\b|BANH DUC|MAM BANH|NGUYEN LIEU|\bNVL\b)/, SHIP_NCC, 'high', 'Ship nguyên liệu (tào phớ, rau, trái cây…)'],
  [/(SHIP|GIAO|CHUYEN|VAN CHUYEN).*(BEP TONG|TU BEP|TU NGUYEN TRAI|TU THAO DIEN|TU CUU LONG|TU CL\b|TU TD\b|TU NT\b)|TU BEP TONG|TU CL\b/, INTERNAL, 'high', 'Chuyển hàng giữa bếp tổng và cửa hàng'],
  [/\bSHIP\b|SHIPPER|GRAB EXPRESS|GIAO HANG/, SHIP, 'high', 'Ship khác'],
  [/SU KIEN|BOOKING|QUA TANG/, 'Sự kiện, booking, quà tặng', 'high', 'Sự kiện'],
  [/HOTLINE|\bHL\b|B2B|\b(CL|TD|NT)\d{3,}/, SHIP_HOTLINE, 'low', 'Đơn hotline, B2B'],
  [/GIAY|HOP\b|CA DONG|BAO BI|THIA|DUA\b|NAP\b|LY\b/, SUPPLIES, 'low', 'Đồ dùng, bao bì'],
  [/TAO PHO|NHO\b|THANH LONG|TRAI CAY|RAU\b|THIT\b|SUA DAU|BANH\b|\bPHO\b|BAKINGSODA/, MARKET, 'low', 'Mua nguyên liệu lẻ'],
  [/TU BEP TONG|BEP TONG|TU CL\b|TU NGUYEN TRAI|TU THAO DIEN|TU CUU LONG|NOITAO|NOI TAO/, INTERNAL, 'low', 'Chuyển hàng giữa bếp và cửa hàng'],
  [/NHAN HANG/, SHIP_NCC, 'low', 'Nhận hàng (có thể là hàng NCC)'],
  [/CHONG TRAN/, 'Hóa phẩm, CCDC, văn phòng phẩm', 'low', 'Đồ dùng'],
  [/DUY TRI DICH VU|\bVAT\b/, 'Phí ngân hàng', 'low', 'Phí dịch vụ ngân hàng'],
  [/\bMKT\b|MARKETING/, 'Marketing', 'low', 'Marketing'],
  [/\bIN\b/, 'In ấn', 'low', 'In ấn'],
  [/THUC PHAM|SODA|DAU CHUOI|NUOC LEO|BOC THUC PHAM|MUA HANG/, MARKET, 'low', 'Mua nguyên liệu lẻ'],
  [/BANG KEO|KHAN TRANG|ONG DIA|NC RUA CHEN|NUOC RUA CHEN|KHAN GIAY/, 'Hóa phẩm, CCDC, văn phòng phẩm', 'low', 'Đồ dùng'],
  [/SUA CHUA|SUA MAY/, 'Sửa chữa, bảo trì', 'low', 'Có thể là sữa chua (nguyên liệu) chứ không phải sửa chữa'],
]

/**
 * Gợi ý danh mục cho một khoản chi.
 * Ưu tiên: đối tác đã biết (theo số tài khoản nhận), rồi tới luật theo nội dung, cuối cùng lệnh chi mua hàng mặc định là nguyên vật liệu.
 */
const INCOME_RULES: Rule[] = [
  [/NHA AN|\bNA ?-? ?\d{2,3}\b/, 'Thu bán hàng Nhã An', 'high', 'Doanh thu bán Nhã An (mã NA-xxx)'],
  [/MOMO/, 'Thu ví MoMo', 'high', 'Ví MoMo'],
  [/GRAB/, 'Thu ví Grab', 'high', 'Grab thanh toán'],
  [/SHOPEE ?FOOD/, 'Thu ShopeeFood', 'high', 'ShopeeFood thanh toán'],
  [/BEFOOD|BE FOOD/, 'Thu BeFood', 'high', 'BeFood thanh toán'],
  [/XANH ?SM|\bGSM\b/, 'Thu Xanh SM', 'high', 'Xanh SM / GSM'],
  [/MUON (DOANH THU|DT)|MUON DOANH|DIEU CHUYEN (NOI BO|DT|DOANH THU)|CHUYEN NOI BO/, 'Thu nội bộ, điều chuyển', 'high', 'Điều chuyển nội bộ'],
  [/DAU DEN|DAU AN CU|DAU THAI|DAU DA QUA|PHE LIEU|THANH LY/, 'Thu thanh lý (dầu đã qua sử dụng, phế liệu)', 'high', 'Thanh lý, phế liệu'],
  [/^DOANH THU TIEN MAT/, 'Thu tiền mặt cửa hàng', 'high', 'Doanh thu tiền mặt'],
  [/NOP TIEN|DOANH THU TIEN MAT/, 'Thu tiền mặt cửa hàng', 'high', 'Nộp tiền mặt vào tài khoản'],
  [/FUNDIIN|THANH TOAN XOI|COC XOI|DICH VU AN UONG|CK BEP MEM|TIEN CON LAI/, 'Thu chuyển khoản khách', 'high', 'Khách chuyển khoản (đơn, cọc, trả góp Fundiin)'],
  [/TRA LAI TAI KHOAN|LAI TIEN GUI|TRA LAI DDA/, 'Thu khác', 'high', 'Lãi tiền gửi'],
  [/LAM BE|LAM VO|BOI THUONG|DEN BU/, 'Thu khác', 'high', 'Nhân viên đền bù đồ hư'],
  [/CHI SAI|THU NHAM|HOAN TIEN|HOAN LAI|THU LAI TIEN|LAP PHIEU CHI/, 'Thu khác', 'low', 'Hoàn, thu nhầm'],
  [/CT DEN|MBVCB|VCBCSH|CK DON|TRANSFERS MONEY|CHUYEN TIEN|CHUYEN KHOAN|TT CTY TNHH MEM NGON|TT XOI MEM|IBFT/, 'Thu chuyển khoản khách', 'low', 'Tiền chuyển khoản vào'],
]

export function suggestCategory(
  t: Pick<Tx, 'type' | 'note' | 'counterparty_account' | 'amount'>,
  partnerFor: (t: Pick<Tx, 'note' | 'counterparty_account' | 'amount'>) => Partner | undefined,
): Suggestion | null {
  const note = plain(t.note)
  if (t.type === 'income') {
    for (const [re, cat, conf, why] of INCOME_RULES) if (re.test(note)) return { cat, conf, why }
    return null
  }
  const p = partnerFor(t)
  if (p) {
    if (p.kind === 'operating' && SUB_TO_CAT[p.sub_kind]) return { cat: SUB_TO_CAT[p.sub_kind], conf: 'high', why: `Đối tác ${p.name} (${p.sub_kind})` }
    if (p.kind === 'supplier') return { cat: /BAO BI/.test(plain(p.name)) ? SUPPLIES : NVL, conf: 'high', why: `Nhà cung cấp ${p.name}` }
  }
  for (const [re, cat, conf, why] of NAME_RULES) if (re.test(note)) return { cat, conf, why }
  // Lệnh chi trả tiền hàng của công ty: "MEM NGON TTCPMH CHO ...", "TTCPM CHO ..."
  if (/TTCPMH?\b/.test(note)) return { cat: /BAO BI|TUI|GIAY/.test(note) ? SUPPLIES : NVL, conf: 'high', why: 'Lệnh chi mua hàng' }
  for (const [re, cat, conf, why] of RULES) if (re.test(note)) return { cat, conf, why }
  // Lệnh chi theo mẫu có số hóa đơn nhưng không rõ loại
  if (/MEM NGON TTCP/.test(note)) return { cat: NVL, conf: 'low', why: 'Lệnh chi công ty, chưa rõ loại' }
  return null
}

/** Dòng nào được phép gợi ý: chưa có danh mục, đang là "Chi khác" hoặc "Ship, vận chuyển" chung (để tách ship theo mục đích) */
export function needsCategory(t: Tx, cats: Category[]): boolean {
  if (!t.category_id) return true
  const n = cats.find((c) => c.id === t.category_id)?.name
  return n === 'Chi khác' || n === 'Ship, vận chuyển' || n === 'Thu khác' || n === UNCLASSIFIED.expense || n === UNCLASSIFIED.income
}

/**
 * Tìm đối tác của một khoản chi: theo số tài khoản đối ứng (nếu sao kê có), nếu không thì theo lệnh chi
 * cùng số tiền mà số hóa đơn nằm trong nội dung khoản chi.
 */
export function partnerLookup(partners: Partner[], accounts: PartnerAccount[], orders: PayOrder[] = []) {
  const byId = new Map(partners.map((p) => [p.id, p]))
  const byAcct = new Map(accounts.map((a) => [a.account_no, byId.get(a.partner_id)]))
  const refs = orders
    .map((o) => ({ amount: o.amount, ref: plain(o.invoice_no).replace(/^DDH\s+/, '').trim(), partner: byAcct.get(o.account_no) }))
    .filter((o) => o.ref.length >= 3 && o.partner)
  return (t: Pick<Tx, 'note' | 'counterparty_account' | 'amount'>): Partner | undefined => {
    if (t.counterparty_account) {
      const p = byAcct.get(t.counterparty_account)
      if (p) return p
    }
    const note = plain(t.note)
    return refs.find((o) => o.amount === t.amount && note.includes(o.ref))?.partner
  }
}

/**
 * Tự gán danh mục CHẮC CHẮN cho các khoản sắp nhập (dùng lúc nhập sao kê).
 * Chỉ đụng khoản chưa có danh mục rõ (trống, Chi khác, Thu khác, Chưa phân loại, ship chung). Trả về số khoản đã gán.
 */
export function autoCategorize<T extends Pick<Tx, 'type' | 'note' | 'counterparty_account' | 'amount'> & { category_id: string | null }>(
  rows: T[],
  cats: Category[],
  partnerFor: (t: Pick<Tx, 'note' | 'counterparty_account' | 'amount'>) => Partner | undefined,
): number {
  const byName = new Map(cats.filter((c) => c.is_active).map((c) => [`${c.type}|${c.name}`, c]))
  let n = 0
  for (const r of rows) {
    if (!needsCategory(r as unknown as Tx, cats)) continue
    const s = suggestCategory(r, partnerFor)
    const c = s?.conf === 'high' ? byName.get(`${r.type}|${s.cat}`) : undefined
    if (c && c.id !== r.category_id) { r.category_id = c.id; n++ }
  }
  return n
}
