/**
 * NHÂN SỰ · COL (chi phí lương). Hàm thuần, không gọi mạng.
 *
 * Định nghĩa theo file gốc MEM_COL_chi-phi-luong_HRM.md (Drive, bản gốc duy nhất):
 *   COL = Tổng lương (gross) + Bảo hiểm công ty nộp + Trích trước tháng 13 + Chi phí ngoài HRM
 *   % COL = COL ÷ doanh thu cùng kỳ. Mục tiêu định biên: 10–12% doanh thu.
 *   Không cộng: BH nhân viên nộp, thuế TNCN, giữ lương, ứng lương (là khoản trừ vào thực nhận).
 *
 * Web không tự sinh số: mỗi tháng dán khối JSON "số tháng dạng máy đọc" của file gốc,
 * web kiểm tra cộng dồn, tính lại COL và chỉ ra chỗ thiếu hoặc lệch.
 */

export const TARGET_LO = 0.1
export const TARGET_HI = 0.12
export const BH_CTY_RATE = 0.215
export const BH_NV_RATE = 0.105

type N = number | null | undefined

export interface ColCompany {
  so_dong_nhan_su?: N
  gio_tinh_luong?: N
  gio_tang_ca?: N
  luong_tang_ca?: N
  tong_phu_cap?: N
  tong_phieu_cong?: N
  tong_phieu_tru?: N
  tong_luong_gross: number
  bh_nhan_vien_nop?: N
  thuc_nhan?: N
  bh_cong_ty_nop?: N
  /** Trích trước lương tháng 13 / thưởng Tết phân bổ cho tháng này. Bỏ trống = chưa có số. */
  thang_13?: N
  /** Cơm nhân viên, đồng phục, tuyển dụng, đào tạo. Bỏ trống = chưa có số. */
  ngoai_hrm?: N
  col?: N
  doanh_thu?: N
  pct_col_tren_doanh_thu?: N
}
export interface ColDept { bo_phan: string; nguoi?: N; gio?: N; gross: number; bh_cong_ty?: N; ghi_chu?: string }
export interface ColBranch { chi_nhanh: string; gio?: N; gio_tang_ca?: N; gross: number; doanh_thu?: N; ghi_chu?: string; theo_doi?: boolean }
export interface ColSnapshot {
  ky: string
  nguon?: string
  don_vi_tien?: string
  cong_ty: ColCompany
  theo_bo_phan?: ColDept[]
  theo_chi_nhanh?: ColBranch[]
}
export interface ColRow { month: string; data: ColSnapshot; note: string; updated_at?: string }

/* ---------- Đọc dữ liệu dán vào ---------- */

/** Nhận cả file .md (lấy khối ```json đầu tiên có "ky") hoặc JSON trần. */
export function parseSnapshot(text: string): { snap: ColSnapshot | null; error: string | null } {
  const t = text.trim()
  if (!t) return { snap: null, error: 'Chưa dán nội dung.' }
  let raw = t
  if (!t.startsWith('{')) {
    const blocks = [...t.matchAll(/```json\s*([\s\S]*?)```/g)].map((m) => m[1])
    const hit = blocks.find((b) => /"ky"\s*:/.test(b))
    if (!hit) return { snap: null, error: 'Không thấy khối ```json có trường "ky". Dán cả file .md hoặc chỉ khối JSON ở mục “Số tháng dạng máy đọc”.' }
    raw = hit
  }
  // File trên Drive đôi khi bị chèn dấu \ trước _ [ ] khi xuất qua Google Docs
  raw = raw.replace(/\\([_[\]])/g, '$1')
  let o: unknown
  try { o = JSON.parse(raw) } catch (e) { return { snap: null, error: `JSON không hợp lệ: ${(e as Error).message}` } }
  const s = o as ColSnapshot
  if (!s || typeof s !== 'object') return { snap: null, error: 'Nội dung không phải một đối tượng JSON.' }
  if (typeof s.ky !== 'string' || !/^\d{4}-\d{2}$/.test(s.ky)) return { snap: null, error: 'Thiếu "ky" dạng YYYY-MM (ví dụ "2026-11").' }
  if (!s.cong_ty || !isNum(s.cong_ty.tong_luong_gross)) return { snap: null, error: 'Thiếu "cong_ty.tong_luong_gross".' }
  for (const d of s.theo_bo_phan ?? []) if (typeof d.bo_phan !== 'string' || !isNum(d.gross)) return { snap: null, error: 'Mỗi dòng "theo_bo_phan" cần "bo_phan" và "gross".' }
  for (const b of s.theo_chi_nhanh ?? []) if (typeof b.chi_nhanh !== 'string' || !isNum(b.gross)) return { snap: null, error: 'Mỗi dòng "theo_chi_nhanh" cần "chi_nhanh" và "gross".' }
  return { snap: s, error: null }
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const sum = (xs: N[]) => xs.reduce<number>((a, x) => a + (isNum(x) ? x : 0), 0)
const div = (a: N, b: N) => (isNum(a) && isNum(b) && b !== 0 ? a / b : null)
const isDerived = (note?: string) => !!note && /suy ra|chua xac minh|chưa xác minh/i.test(note)
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toUpperCase().trim()

/* ---------- Quy ước bộ phận / chi nhánh (mục 2 của file gốc) ---------- */

export type Group = 'Cửa hàng' | 'Bếp tổng' | 'Văn phòng' | 'Chưa xếp'
const DEPTS: Record<string, { label: string; group: Group; hint?: string }> = {
  'VAN HANH': { label: 'Vận hành', group: 'Cửa hàng', hint: 'Có người chấm công ở Văn phòng + Bếp tổng: chưa quyết xếp vào đâu' },
  'BEP TRUNG TAM': { label: 'Bếp trung tâm', group: 'Bếp tổng' },
  'KE TOAN': { label: 'Kế toán', group: 'Văn phòng' },
  'MKT - MEDIA': { label: 'MKT - Media', group: 'Văn phòng' },
  'VAN HANH BO': { label: 'Vận hành BO', group: 'Văn phòng' },
}
export function deptInfo(name: string) { return DEPTS[plain(name)] ?? { label: name, group: 'Chưa xếp' as Group } }

export function branchLabel(name: string): string {
  const p = plain(name)
  if (p.startsWith('NGUYEN TRAI') || p.includes('CUU LONG.')) return 'Nguyễn Trãi cũ'
  if (p.includes('THAO DIEN')) return 'Thảo Điền'
  if (p.includes('VAN PHONG')) return 'Văn phòng + Bếp tổng'
  if (p.includes('CUU LONG')) return 'Cửu Long'
  return name
}

/* ---------- Tính COL ---------- */

export interface Check { level: 'ok' | 'warn' | 'bad'; text: string }
export interface DeptOut { name: string; group: Group; hint?: string; people: N; hours: N; gross: number; bh: number | null; col: number; perHour: number | null; share: number | null; derived: boolean; note?: string }
export interface BranchOut { name: string; hours: N; otHours: N; gross: number; revenue: N; pct: number | null; tracked: boolean; derived: boolean; note?: string }
export interface ColResult {
  gross: number
  bh: number | null
  t13: number | null
  other: number | null
  /** COL theo những dòng đang có số */
  col: number
  /** Các dòng của công thức chưa có số */
  missing: string[]
  revenue: number | null
  pctCol: number | null
  pctGross: number | null
  hours: number | null
  perHour: number | null
  /** COL vượt mức trần 12% doanh thu bao nhiêu đồng (âm = còn dư địa) */
  overTarget: number | null
  depts: DeptOut[]
  groups: { group: Group; people: number; hours: number; gross: number; bh: number; col: number }[]
  branches: BranchOut[]
  checks: Check[]
}

const TOL = 1 // sai số làm tròn cho phép, đồng
const fmt = (n: number) => Math.round(n).toLocaleString('vi-VN')
const fmtH = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 2 })

export function computeCol(s: ColSnapshot): ColResult {
  const c = s.cong_ty
  const gross = c.tong_luong_gross
  const bh = isNum(c.bh_cong_ty_nop) ? c.bh_cong_ty_nop : null
  const t13 = isNum(c.thang_13) ? c.thang_13 : null
  const other = isNum(c.ngoai_hrm) ? c.ngoai_hrm : null
  const col = gross + (bh ?? 0) + (t13 ?? 0) + (other ?? 0)
  const missing: string[] = []
  if (bh == null) missing.push('Bảo hiểm công ty nộp')
  if (t13 == null) missing.push('Trích trước tháng 13 / thưởng Tết')
  if (other == null) missing.push('Chi phí ngoài HRM (cơm, đồng phục, tuyển dụng, đào tạo)')
  const revenue = isNum(c.doanh_thu) && c.doanh_thu > 0 ? c.doanh_thu : null
  const hours = isNum(c.gio_tinh_luong) ? c.gio_tinh_luong : null
  const checks: Check[] = []

  /* Bộ phận */
  const ds = s.theo_bo_phan ?? []
  const depts: DeptOut[] = ds.map((d) => {
    const info = deptInfo(d.bo_phan)
    const dbh = isNum(d.bh_cong_ty) ? d.bh_cong_ty : null
    const dcol = d.gross + (dbh ?? 0)
    return { name: info.label, group: info.group, hint: info.hint, people: d.nguoi, hours: d.gio, gross: d.gross, bh: dbh, col: dcol, perHour: div(dcol, d.gio), share: null, derived: isDerived(d.ghi_chu), note: d.ghi_chu }
  })
  const deptCol = sum(depts.map((d) => d.col))
  depts.forEach((d) => { d.share = div(d.col, deptCol) })

  const groupOrder: Group[] = ['Cửa hàng', 'Bếp tổng', 'Văn phòng', 'Chưa xếp']
  const groups = groupOrder.map((g) => {
    const xs = depts.filter((d) => d.group === g)
    return { group: g, people: sum(xs.map((d) => d.people)), hours: sum(xs.map((d) => d.hours)), gross: sum(xs.map((d) => d.gross)), bh: sum(xs.map((d) => d.bh)), col: sum(xs.map((d) => d.col)) }
  }).filter((g) => g.col || g.people)

  /* Chi nhánh */
  const branches: BranchOut[] = (s.theo_chi_nhanh ?? []).map((b) => {
    const name = branchLabel(b.chi_nhanh)
    const rev = isNum(b.doanh_thu) && b.doanh_thu > 0 ? b.doanh_thu : null
    return { name, hours: b.gio, otHours: b.gio_tang_ca, gross: b.gross, revenue: rev, pct: div(b.gross, rev), tracked: b.theo_doi !== false && name !== 'Nguyễn Trãi cũ', derived: isDerived(b.ghi_chu), note: b.ghi_chu }
  })

  /* ---------- Kiểm tra cộng dồn và chỗ lệch ---------- */
  if (ds.length) {
    const g = sum(ds.map((d) => d.gross))
    checks.push(Math.abs(g - gross) <= TOL
      ? { level: 'ok', text: `Cộng tổng lương các bộ phận = ${fmt(g)}, khớp tổng công ty.` }
      : { level: 'bad', text: `Cộng tổng lương các bộ phận = ${fmt(g)}, lệch ${fmt(g - gross)} so với tổng công ty ${fmt(gross)}.` })
    if (isNum(c.so_dong_nhan_su)) {
      const p = sum(ds.map((d) => d.nguoi))
      if (p !== c.so_dong_nhan_su) checks.push({ level: 'warn', text: `Cộng số người các bộ phận = ${p}, khác số dòng nhân sự ${c.so_dong_nhan_su}.` })
    }
    if (hours != null) {
      const h = sum(ds.map((d) => d.gio))
      if (Math.abs(h - hours) > 0.01) checks.push({ level: 'warn', text: `Cộng giờ các bộ phận = ${fmtH(h)}, khác giờ tính lương công ty ${fmtH(hours)}.` })
    }
    if (bh != null) {
      const b = sum(ds.map((d) => d.bh_cong_ty))
      if (Math.abs(b - bh) > TOL) checks.push({ level: 'bad', text: `Cộng BH công ty các bộ phận = ${fmt(b)}, lệch ${fmt(b - bh)} so với tổng ${fmt(bh)}.` })
    }
    for (const d of depts) {
      if (d.derived) checks.push({ level: 'warn', text: `${d.name}: có số suy ra, chưa đọc trực tiếp (${d.note}).` })
      if (d.bh != null && d.gross > 0 && d.bh > d.gross * BH_CTY_RATE * 1.5) {
        checks.push({ level: 'warn', text: `${d.name}: BH công ty ${fmt(d.bh)} cao bất thường so với tổng lương ${fmt(d.gross)} (bằng ${Math.round((d.bh / d.gross) * 100)}%, mức đóng chuẩn 21,5% lương đóng BH). Nên đối chiếu báo cáo Chi phí bảo hiểm theo mã nhân viên.` })
      }
    }
  }

  if (isNum(c.col) && Math.abs(c.col - (gross + (bh ?? 0))) > TOL) {
    checks.push({ level: 'bad', text: `COL ghi trong file ${fmt(c.col)} khác tổng lương + BH công ty = ${fmt(gross + (bh ?? 0))}.` })
  }
  if (bh != null && isNum(c.bh_nhan_vien_nop) && c.bh_nhan_vien_nop > 0) {
    const baseCty = bh / BH_CTY_RATE
    const baseNv = c.bh_nhan_vien_nop / BH_NV_RATE
    checks.push(Math.abs(baseCty - baseNv) <= 1000
      ? { level: 'ok', text: `BH công ty và BH nhân viên cùng suy ra lương đóng BH ${fmt(baseCty)} (21,5% và 10,5%), khớp nhau.` }
      : { level: 'warn', text: `Lương đóng BH suy từ phần công ty là ${fmt(baseCty)}, từ phần nhân viên là ${fmt(baseNv)}: lệch ${fmt(baseCty - baseNv)}.` })
  }
  if (isNum(c.bh_nhan_vien_nop) && isNum(c.thuc_nhan)) {
    const gap = gross - c.bh_nhan_vien_nop - c.thuc_nhan
    if (Math.abs(gap) > TOL) checks.push({ level: 'warn', text: `Tổng lương − BH nhân viên − thực nhận = ${fmt(gap)}, chưa giải thích. Có thể là thuế TNCN, giữ lương hoặc ứng lương: không ảnh hưởng COL nhưng nên ghi vào file.` })
  }
  if (isNum(c.pct_col_tren_doanh_thu) && revenue) {
    const calc = (col / revenue) * 100
    if (t13 == null && other == null && Math.abs(calc - c.pct_col_tren_doanh_thu) > 0.05) checks.push({ level: 'warn', text: `% COL ghi trong file ${c.pct_col_tren_doanh_thu}% khác số tính lại ${calc.toFixed(2)}%.` })
  }
  if (branches.length) {
    const bg = sum(branches.map((b) => b.gross))
    const diff = bg - gross
    if (Math.abs(diff) > TOL) {
      const byMinus = isNum(c.tong_phieu_tru) && Math.abs(diff - c.tong_phieu_tru) <= TOL
      checks.push(byMinus
        ? { level: 'ok', text: `Cộng các chi nhánh = ${fmt(bg)}, cao hơn tổng công ty đúng bằng tổng phiếu trừ tiền ${fmt(diff)} (bảng theo chi nhánh hiện lương trước phiếu trừ).` }
        : { level: 'warn', text: `Cộng các chi nhánh = ${fmt(bg)}, lệch ${fmt(diff)} so với tổng công ty. Bảng theo chi nhánh hiện lương trước phiếu trừ tiền; nếu khoản lệch bằng tổng phiếu trừ thì hợp lệ.` })
    }
    if (hours != null) {
      const bh2 = sum(branches.map((b) => b.hours))
      if (Math.abs(bh2 - hours) > 0.01) checks.push({ level: 'warn', text: `Cộng giờ các chi nhánh = ${fmtH(bh2)}, khác giờ công ty ${fmtH(hours)}.` })
    }
    if (isNum(c.gio_tang_ca)) {
      const known = branches.filter((b) => isNum(b.otHours))
      const unknown = branches.filter((b) => !isNum(b.otHours))
      if (unknown.length === 1) {
        unknown[0].otHours = c.gio_tang_ca - sum(known.map((b) => b.otHours))
        checks.push({ level: 'warn', text: `${unknown[0].name}: giờ tăng ca không có trong file, suy ra = ${fmtH(unknown[0].otHours)} (tổng công ty trừ các chi nhánh còn lại).` })
      }
    }
    for (const b of branches) if (b.derived) checks.push({ level: 'warn', text: `${b.name}: giờ và tổng lương là số SUY RA (tổng công ty trừ các đơn vị khác), chưa xác minh.` })
    checks.push({ level: 'warn', text: 'BH công ty nộp chưa chia được về từng chi nhánh (báo cáo bảo hiểm chỉ lọc theo bộ phận). Bảng chi nhánh đang là tổng lương, chưa phải COL đầy đủ.' })
  }
  if (t13 == null || other == null) checks.push({ level: 'warn', text: `Chưa có số: ${missing.filter((m) => m !== 'Bảo hiểm công ty nộp').join('; ')}. COL đang thấp hơn thực tế đúng bằng các khoản này.` })
  if (hours != null) checks.push({ level: 'warn', text: 'Chi phí một giờ đang chia cho giờ TÍNH LƯƠNG (đã chặn theo độ dài ca), chưa phải giờ thực tế.' })

  return {
    gross, bh, t13, other, col, missing, revenue,
    pctCol: div(col, revenue), pctGross: div(gross, revenue),
    hours, perHour: div(col, hours),
    overTarget: revenue ? col - TARGET_HI * revenue : null,
    depts, groups, branches, checks,
  }
}
