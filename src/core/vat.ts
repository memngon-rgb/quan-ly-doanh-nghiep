/**
 * Thuế suất GTGT đầu ra dùng để TẠM TÍNH khi ngày đó chưa có số thuế thật từ iPOS.
 * Hết 31/12/2026 là 8%, từ 01/01/2027 là 10%. Giá bán của Mềm đã gồm VAT.
 */
export const vatPct = (date: string): number => (date.slice(0, 7) >= '2027-01' ? 10 : 8)

/** Phần VAT nằm trong giá đã gồm VAT (10% → 10/110). Nhận 'YYYY-MM' hoặc 'YYYY-MM-DD'. */
export const vatShare = (date: string): number => vatPct(date) / (100 + vatPct(date))
