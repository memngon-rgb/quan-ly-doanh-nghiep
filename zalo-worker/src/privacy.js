/**
 * Che số điện thoại Việt Nam trong tin nhắn trước khi đưa lên web (quy tắc dự án số 4).
 * 0901234567, 090 123 4567, 090.123.4567, +84 901 234 567, 84901234567 → 090****567
 */
const PHONE = /(?<![\d])(?:\+?84|0)(?:[\s.-]?\d){8,10}(?![\d])/g

export function maskPhones(text) {
  if (!text) return text
  return text.replace(PHONE, (m) => {
    const d = m.replace(/\D/g, '')
    const local = d.startsWith('84') ? '0' + d.slice(2) : d
    if (local.length < 9 || local.length > 11) return m
    return local.slice(0, 3) + '****' + local.slice(-3)
  })
}
