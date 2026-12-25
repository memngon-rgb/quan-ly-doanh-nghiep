/** Giờ Việt Nam = UTC+7, không đổi giờ theo mùa. */
const VN = 7 * 3600_000

/** Ngày (YYYY-MM-DD) theo giờ Việt Nam của một thời điểm (ms hoặc ISO). */
export const vnDay = (t) => new Date(new Date(t).getTime() + VN).toISOString().slice(0, 10)
/** Giờ:phút Việt Nam */
export const vnTime = (t) => new Date(new Date(t).getTime() + VN).toISOString().slice(11, 16)
/** Khoảng [from, to) theo UTC của một ngày Việt Nam */
export const vnDayRange = (day) => {
  const from = new Date(Date.parse(day + 'T00:00:00Z') - VN)
  return { from: from.toISOString(), to: new Date(from.getTime() + 86400_000).toISOString() }
}
export const vnHour = (t = Date.now()) => new Date(new Date(t).getTime() + VN).getUTCHours()
export const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10)
