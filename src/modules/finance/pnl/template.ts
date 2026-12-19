/**
 * KHUNG P&L QUẢN TRỊ MỀM NGON — bám theo form "P&L T11" (Google Sheets).
 * File này chỉ chứa cấu trúc dòng, KHÔNG chứa số liệu thật (repo public).
 * Thứ tự dòng = thứ tự trên form, dùng để đọc lại form theo thứ tự (không cố định vị trí ô).
 */

export type Unit = 'BT' | 'CL' | 'TD' | 'NT' | 'VP'
export const UNITS: Unit[] = ['BT', 'CL', 'TD', 'NT', 'VP']
export const STORES: Unit[] = ['CL', 'TD', 'NT']
export const UNIT_LABEL: Record<Unit, string> = { BT: 'Bếp tổng', CL: 'Cửu Long', TD: 'Thảo Điền', NT: 'Nguyễn Trãi', VP: 'Văn phòng' }
/** Nhận diện cột đơn vị ở dòng tiêu đề của form (đã bỏ dấu, chữ thường) */
export const UNIT_MATCH: Record<Unit | 'ALL', string> = { ALL: 'tong', BT: 'bep tong', CL: 'cuu long', TD: 'thao dien', NT: 'nguyen trai', VP: 'van phong' }

export type Channel = 'TAI_CHO' | 'MANG_VE' | 'HOTLINE' | 'B2B' | 'GRAB' | 'SHOPEE' | 'XANHSM' | 'BE' | 'KHAC'
export const CHANNELS: { id: Channel; label: string; sheet: string }[] = [
  { id: 'TAI_CHO', label: 'Tại chỗ', sheet: 'tai cho' },
  { id: 'MANG_VE', label: 'Mang về', sheet: 'mang ve' },
  { id: 'HOTLINE', label: 'Hotline', sheet: 'hotline' },
  { id: 'B2B', label: 'B2B / đơn khách', sheet: 'b2b' },
  { id: 'GRAB', label: 'GrabFood', sheet: 'grab' },
  { id: 'SHOPEE', label: 'ShopeeFood', sheet: 'shopee' },
  { id: 'XANHSM', label: 'Xanh SM', sheet: 'xanh sm' },
  { id: 'BE', label: 'BeFood', sheet: 'befood' },
  { id: 'KHAC', label: 'Kênh khác (chưa gán)', sheet: '' },
]
export const APP_CHANNELS: Channel[] = ['GRAB', 'SHOPEE', 'XANHSM', 'BE']

/** Tên nguồn đơn trên iPOS/D5 → kênh của form. GRAB_ANVAT cộng vào GrabFood. */
export function channelOf(name: string, norm: (s: unknown) => string): Channel {
  const n = norm(name)
  if (n.includes('grab')) return 'GRAB'
  if (n.includes('shopee')) return 'SHOPEE'
  if (n.includes('xanh')) return 'XANHSM'
  if (n.startsWith('be') || n.includes('befood')) return 'BE'
  if (n.includes('tai cho')) return 'TAI_CHO'
  if (n.includes('mang ve')) return 'MANG_VE'
  if (n.includes('hotline')) return 'HOTLINE'
  if (n.includes('b2b')) return 'B2B'
  return 'KHAC'
}

export type Kind = 'section' | 'group' | 'item' | 'info' | 'result'
export interface Row {
  id: string
  label: string
  kind: Kind
  /** nhóm cha (với item/info) */
  group?: string
  /** chuỗi đầu nhãn trên form (đã bỏ dấu); trống = dòng chỉ có trên web */
  match: string
  /** group không cộng từ dòng con (giá vốn tính bằng tồn kho, thuê mặt bằng) */
  leaf?: boolean
  /** dòng chỉ có trên web, không báo thiếu khi đọc form */
  optional?: boolean
  /** khoản lương/nhân sự (để đối chiếu tổng chi phí nhân sự) */
  payroll?: boolean
}

const r = (id: string, label: string, kind: Kind, match: string, extra: Partial<Row> = {}): Row => ({ id, label, kind, match, ...extra })
const items = (group: string, list: [string, string, string, Partial<Row>?][], kind: Kind = 'item') =>
  list.map(([id, label, match, extra]) => r(`${group}.${id}`, label, kind, match, { group, ...extra }))

const chan = (group: string, kind: Kind = 'item') =>
  CHANNELS.map((c) => r(`${group}.${c.id}`, c.label, kind, c.sheet, { group, optional: c.id === 'KHAC' }))

const stockInfo = (g: string, cl = false) => items(g, [
  ['ton_dau', 'Tồn đầu kỳ', 'hang hoa ton - dau ky'],
  ['nhap', 'Nhập mua trong tháng', 'hang hoa nhap trong thang'],
  ['nhap_dc', 'Nhập điều chuyển nội bộ', 'nhap dieu chuyen'],
  ['xuat_dc', 'Xuất điều chuyển nội bộ', 'xuat dieu chuyen'],
  ...(cl ? [['cl_dc', 'Chênh lệch điều chuyển chờ đối soát', 'chenh lech dieu chuyen', { optional: true }] as [string, string, string, Partial<Row>]] : []),
  ['ton_cuoi', 'Tồn cuối kỳ', 'hang hoa ton - cuoi ky'],
], 'info')

export const ROWS: Row[] = [
  r('S1', 'I. DOANH THU TỪ BÁN HÀNG', 'section', 'i. doanh thu'),
  r('gross', 'Doanh thu (gross)', 'group', 'doanh thu (gross)'),
  ...chan('gross'),
  r('ded', 'Giảm giá + hoa hồng app', 'group', 'discount + com'),
  ...chan('ded'),
  r('net', 'DOANH THU GỒM THUẾ', 'result', 'doanh thu gom thue'),
  ...chan('net', 'info'),

  r('S2', 'II. GIÁ VỐN HÀNG BÁN', 'section', 'ii. gia von'),
  r('nvl', 'Nguyên vật liệu sử dụng', 'group', 'nguyen vat lieu su dung', { leaf: true }),
  ...stockInfo('nvl', true),
  r('vtth', 'Vật tư tiêu hao', 'group', 'vat tu tieu hao', { leaf: true }),
  ...stockInfo('vtth'),
  r('bep', 'Chi phí bếp - kho trung tâm', 'group', 'chi phi bep - kho'),
  ...items('bep', [
    ['thue', 'Chi phí thuê', 'chi phi thue'],
    ['dien', 'Điện', 'dien'],
    ['nuoc', 'Nước', 'nuoc'],
    ['wifi', 'Wifi', 'wifi'],
    ['rac', 'Rác', 'rac'],
    ['kho_lanh', 'Thuê kho lạnh', 'chi phi thue kho lanh'],
    ['luong', 'Lương nhân sự bếp', 'chi phi luong nhan su bep', { payroll: true }],
    ['luong_tv', 'Lương thời vụ', 'chi phi luong thoi vu', { payroll: true }],
  ]),
  r('bep.bh_nld', 'BHXH thu của NLĐ (đã nằm trong lương)', 'info', 'chi phi bhxh thu cua nld', { group: 'bep' }),
  ...items('bep', [
    ['tncn', 'Thuế TNCN tạm tính', 'thue tncn', { payroll: true }],
    ['bh_cty', 'BHXH công ty đóng', 'chi phi bhxh cty', { payroll: true }],
    ['bao_ve', 'Lương bảo vệ', 'luong bao ve'],
  ]),
  r('gp', 'LỢI NHUẬN GỘP', 'result', 'loi nhuan gop'),

  r('S3', 'III. CHI PHÍ VẬN HÀNH CỬA HÀNG', 'section', 'iii. chi phi van hanh cua hang'),
  r('thue_mb', 'Chi phí thuê mặt bằng', 'group', 'chi phi thue mat bang', { leaf: true }),
  r('tien_ich', 'Tiện ích cố định', 'group', 'tien ich co dinh'),
  ...items('tien_ich', [
    ['dien', 'Điện', 'dien'],
    ['nuoc', 'Nước', 'nuoc'],
    ['phi_dv', 'Phí dịch vụ', 'phi dich vu'],
    ['rac', 'Rác', 'rac'],
    ['wifi', 'Wifi', 'wifi'],
    ['may_rua', 'Thuê máy rửa chén', 'chi phi thue may rua chen'],
    ['dien_thoai', 'Điện thoại', 'dien thoai'],
  ]),
  r('foh', 'Lương FOH', 'group', 'luong foh'),
  ...items('foh', [
    ['luong', 'Lương nhân sự', 'luong nhan su', { payroll: true }],
    ['luong_tv', 'Lương thời vụ tiệc', 'luong thoi vu tiec', { payroll: true }],
  ]),
  r('foh.bh_nld', 'BHXH thu của NLĐ (đã nằm trong lương)', 'info', 'chi phi bhxh thu cua nld', { group: 'foh' }),
  ...items('foh', [
    ['tncn', 'Thuế TNCN tạm tính', 'thue tncn', { payroll: true }],
    ['bh_cty', 'BHXH công ty đóng', 'chi phi bhxh cty', { payroll: true }],
    ['bao_ve', 'Lương bảo vệ / gửi xe', 'luong bao ve'],
  ]),
  r('hvs', 'Hoá phẩm vệ sinh, CCDC', 'group', 'hoa pham ve sinh', { leaf: true }),
  ...stockInfo('hvs'),
  r('khac', 'Chi phí khác', 'group', 'chi phi khac'),
  ...items('khac', [
    ['ship_ch', 'Ship đơn hàng giữa cửa hàng', 'chi phi ship don hang giua'],
    ['xe_van', 'Vận chuyển hàng xe van', 'chi phi van chuyen hang xe van'],
    ['ship_tl_ncc', 'Ship đơn, tài liệu của NCC', 'chi phi ship don, tai lieu'],
    ['ship_bt', 'Ship đơn hàng với bếp tổng, VP', 'chi phi ship don hang voi bep'],
    ['ship_ncc', 'Ship đơn của NCC', 'chi phi ship don cua ncc'],
    ['ship_hotline', 'Ship đơn hàng hotline', 'chi phi ship don hang hotline'],
    ['hoan_tien', 'Hoàn tiền cho khách (huỷ bill…)', 'hoan tien cho khach'],
    ['ccdc_ngay', 'Chi phí khác (CCDC hằng ngày)', 'chi phi khac ( ccdc'],
    ['phi_nop_tien', 'Phí nộp tiền ngân hàng', 'phi nop tien'],
    ['gui_xe', 'Chi phí gửi xe', 'chi phi gui xe'],
    ['lay_hang_sep', 'Lấy hàng cho Sếp, Sếp mượn tiền', 'chi phi lay hang cho sep'],
    ['lay_hang_cty', 'Lấy hàng cho công ty', 'chi phi lay hang cho cong ty'],
    ['in_an', 'Chi phí in ấn', 'chi phi in an'],
    ['diet_chuot', 'Diệt chuột', 'chi phi diet chuot'],
    ['nuoc_uong', 'Nước uống', 'nuoc uong'],
    ['do_cung', 'Đồ cúng', 'do cung'],
    ['su_kien', 'Phục vụ bán hàng sự kiện', 'chi phi phuc vu ban hang su kien'],
    ['sua_chua', 'Sửa chữa, bảo trì', 'chi phi sua chua'],
    ['test_mon', 'Test món', 'test mon'],
  ]),

  r('S4', 'IV. CHI PHÍ VẬN HÀNH VĂN PHÒNG', 'section', 'iv. chi phi van hanh van phong'),
  r('boh', 'Lương BOH', 'group', 'luong boh'),
  ...items('boh', [
    ['mkt', 'Lương P.Marketing & Media', 'luong p.marketing', { payroll: true }],
    ['kt', 'Lương P.Kế toán / Tài chính', 'luong p.ke toan', { payroll: true }],
    ['vh', 'Lương P.Vận hành / HR', 'luong p.van hanh', { payroll: true }],
    ['rd', 'Lương P.R&D & KDNQ', 'luong p. r&d', { payroll: true }],
    ['bod', 'Lương BOD', 'luong bod', { payroll: true }],
  ]),
  r('boh.bh_nld', 'BHXH thu của NLĐ (đã nằm trong lương)', 'info', 'chi phi bhxh thu cua nld', { group: 'boh' }),
  ...items('boh', [
    ['tncn', 'Thuế TNCN tạm tính', 'thue tncn', { payroll: true }],
    ['bh_cty', 'BHXH công ty đóng', 'chi phi bhxh cty', { payroll: true }],
    ['bh_thay', 'BH NLĐ công ty đóng thay (ngoài lương)', '', { optional: true, payroll: true }],
  ]),
  r('soft', 'Chi phí soft - hardware', 'group', 'chi phi soft'),
  ...items('soft', [
    ['ivt', 'Phần mềm kho IVT', 'phan mem kho'],
    ['hrm', 'Phần mềm nhân sự HRM', 'phan mem nhan su'],
    ['ketoan', 'Phần mềm kế toán', 'phan mem ke toan'],
    ['sua_chua', 'Phí sửa chữa, đầu tư thêm', 'phi sua chua'],
  ]),
  r('doi_tac', 'Chi phí đối tác / ngoại giao', 'group', 'chi phi doi tac'),
  ...items('doi_tac', [['cong_tac', 'Công tác phí', 'cong tac phi']]),
  r('mkt', 'Chi phí Marketing', 'group', 'chi phi marketing'),
  ...items('mkt', [
    ['vp_dau', 'Vật phẩm tồn đầu kỳ', 'vat pham ton - dau'],
    ['vp_nhap', 'Vật phẩm nhập trong tháng', 'vat pham nhap'],
    ['vp_cuoi', 'Vật phẩm tồn cuối kỳ', 'vat pham ton - cuoi'],
  ], 'info'),
  ...items('mkt', [
    ['media_app', 'Phí media Food App (ads Grab, Shopee)', 'phi media food app'],
    ['booking', 'Phí booking các loại', 'phi booking'],
    ['qua_tang', 'Quà tặng khách', 'qua tang khach'],
    ['ads_crm', 'Phí quảng cáo ads / CRM', 'phi quang cao'],
    ['test_mon', 'Phí test món', 'phi test mon'],
    ['in_an', 'Phí in ấn phẩm', 'phi in an pham'],
  ]),
  r('kq_truoc_vat', 'KẾT QUẢ VẬN HÀNH TRƯỚC VAT', 'result', 'ket qua van hanh truoc vat'),

  r('S5', 'V. THUẾ VAT & KẾT QUẢ', 'section', 'v. thue gtgt'),
  r('vat_out', 'VAT đầu ra (Fabi)', 'item', 'vat dau ra'),
  r('vat_in', 'VAT đầu vào theo hoá đơn', 'item', 'vat dau vao'),
  r('vat_pay', 'VAT dự kiến phải nộp', 'result', 'vat du kien phai nop'),
  r('ln_vh', 'LỢI NHUẬN VẬN HÀNH TẠM TÍNH', 'result', 'loi nhuan van hanh tam tinh'),
  r('thu_khac', 'Thu nhập khác', 'item', 'thu nhap khac'),
  r('lai_lo', 'LÃI / LỖ KINH DOANH TẠM TÍNH', 'result', 'lai / lo kinh doanh tam tinh'),

  r('S6', 'VI. CHI ĐẦU TƯ (NGOÀI P&L)', 'section', 'vi. chi dau tu'),
  r('dau_tu', 'Chi phí đầu tư', 'group', 'chi phi dau tu'),
  ...items('dau_tu', [
    ['ccdc_tscd', 'Đầu tư, mua mới CCDC/TSCĐ', 'chi phi dau tu, mua moi'],
    ['sc_bt_nt', 'Sửa chữa Bếp tổng / NT', 'chi phi sua chua bep tong/nt'],
    ['khac_vp', 'Chi phí khác VP (gửi xe, vệ sinh…)', 'chi phi khac - vp'],
    ['khoa_hoc', 'Khoá học phát triển', 'chi phi khoa hoc'],
    ['khac', 'Chi phí khác', 'chi phi khac'],
    ['atvstp', 'Giấy phép ATVSTP', 'chi phi gp atvstp'],
    ['sc_bt', 'Sửa chữa Bếp tổng', 'chi phi sua chua bep tong'],
    ['sc_ml_vp', 'Sửa máy lạnh văn phòng', 'chi phi sua may lanh'],
  ]),
  r('kq_sau_dt', 'KQ SAU CHI ĐẦU TƯ', 'result', 'kq sau chi dau tu'),

  r('S7', 'VII. TRẢ NỢ (NGOÀI P&L)', 'section', 'vii. tra no'),
  r('tra_no.grab', 'Trả nợ Grab', 'item', 'tra no grab', { group: 'tra_no' }),
  r('tra_no.thuan', 'Trả nợ Thuận', 'item', 'tra no thuan', { group: 'tra_no' }),
  r('tra_no.thue', 'Trả nợ thuế', 'item', 'tra no thue', { group: 'tra_no' }),
  r('tra_no.vpbank', 'Ngân hàng VPBank', 'item', 'ngan hang vp bank', { group: 'tra_no' }),
  r('chenh_lech', 'CHÊNH LỆCH SAU ĐẦU TƯ, TRẢ NỢ', 'result', 'chenh lech sau dau tu'),
]

export const ROW = new Map(ROWS.map((x) => [x.id, x]))
export const childrenOf = (g: string) => ROWS.filter((x) => x.group === g)
export const sumItems = (g: string) => ROWS.filter((x) => x.group === g && x.kind === 'item')

/** Số liệu P&L: dòng → đơn vị → số tiền (đồng nguyên) */
export type Values = Record<string, Partial<Record<Unit, number>>>
export const val = (v: Values, id: string, u: Unit) => v[id]?.[u] ?? 0
export const total = (v: Values, id: string) => UNITS.reduce((s, u) => s + val(v, id, u), 0)

/** Các nhóm chi phí có thể là biến phí theo doanh thu (cửa hàng) */
export const VARIABLE_DEFAULT = new Set(['nvl', 'vtth', 'hvs', 'mkt.media_app'])

/**
 * Tính lại mọi dòng tổng từ dòng chi tiết (dùng cho số dự báo và để đối chiếu form).
 * Dòng "leaf" và dòng item giữ nguyên; group = cộng item; result theo công thức form T11.
 */
export function computeTotals(input: Values): Values {
  const v: Values = JSON.parse(JSON.stringify(input))
  const set = (id: string, f: (u: Unit) => number) => { v[id] = {}; for (const u of UNITS) v[id][u] = f(u) }
  const g = (id: string, u: Unit) => val(v, id, u)
  for (const row of ROWS) if (row.kind === 'group' && !row.leaf) set(row.id, (u) => sumItems(row.id).reduce((s, x) => s + g(x.id, u), 0))
  // doanh thu theo kênh
  for (const c of CHANNELS) set(`net.${c.id}`, (u) => g(`gross.${c.id}`, u) - g(`ded.${c.id}`, u))
  set('net', (u) => g('gross', u) - g('ded', u))
  set('S2', (u) => g('nvl', u) + g('vtth', u) + g('bep', u))
  set('gp', (u) => g('net', u) - g('S2', u))
  set('S3', (u) => g('thue_mb', u) + g('tien_ich', u) + g('foh', u) + g('hvs', u) + g('khac', u))
  set('S4', (u) => g('boh', u) + g('soft', u) + g('doi_tac', u) + g('mkt', u))
  set('kq_truoc_vat', (u) => g('gp', u) - g('S3', u) - g('S4', u))
  set('vat_pay', (u) => g('vat_out', u) - g('vat_in', u))
  set('ln_vh', (u) => g('kq_truoc_vat', u) - g('vat_pay', u))
  set('lai_lo', (u) => g('ln_vh', u) + g('thu_khac', u))
  set('S6', (u) => g('dau_tu', u))
  set('kq_sau_dt', (u) => g('lai_lo', u) - g('S6', u))
  set('tra_no', (u) => sumItems('tra_no').reduce((s, x) => s + g(x.id, u), 0))
  set('S7', (u) => g('tra_no', u))
  set('chenh_lech', (u) => g('kq_sau_dt', u) - g('S7', u))
  return v
}

/** Tổng chi phí nhân sự (lương + TNCN + BH công ty + BH đóng thay), không gồm bảo vệ thuê ngoài, không gồm BH NLĐ đã nằm trong lương */
export const payrollOf = (v: Values, u: Unit) => ROWS.filter((x) => x.payroll).reduce((s, x) => s + val(v, x.id, u), 0)
