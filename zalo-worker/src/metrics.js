/**
 * Số đo chăm sóc khách của một nhóm trong một ngày, tính từ tin nhắn (không cần AI).
 * - Một "lượt khách" = chuỗi tin khách liên tiếp; tính thời gian từ tin ĐẦU của chuỗi đến tin nhân viên kế tiếp.
 * - unanswered = cuối ngày (hoặc tới lúc tính) vẫn còn chuỗi tin khách chưa có ai trả lời.
 * @param {{sent_at: string, staff: boolean}[]} msgs  đã sắp theo thời gian
 */
export function dayMetrics(msgs) {
  let customer = 0, staff = 0, waitingSince = null
  const replies = []
  for (const m of msgs) {
    if (m.staff) {
      staff++
      if (waitingSince != null) { replies.push((Date.parse(m.sent_at) - waitingSince) / 60000); waitingSince = null }
    } else {
      customer++
      if (waitingSince == null) waitingSince = Date.parse(m.sent_at)
    }
  }
  const r1 = (v) => Math.round(v * 10) / 10
  return {
    customer_msgs: customer,
    staff_msgs: staff,
    unanswered: waitingSince == null ? 0 : 1,
    waiting_since: waitingSince == null ? null : new Date(waitingSince).toISOString(),
    reply_avg_min: replies.length ? r1(replies.reduce((a, b) => a + b, 0) / replies.length) : null,
    reply_max_min: replies.length ? r1(Math.max(...replies)) : null,
  }
}
