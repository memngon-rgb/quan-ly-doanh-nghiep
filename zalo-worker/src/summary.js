import { db, must } from './db.js'
import { dayMetrics } from './metrics.js'
import { vnDayRange } from './time.js'

/**
 * Cập nhật SỐ ĐO (không cần AI) của mọi nhóm đang theo dõi cho một ngày (giờ VN):
 * số tin khách / tin Mềm, thời gian trả lời, còn tin khách chưa trả lời.
 * Phần chữ (tóm tắt, vấn đề, việc cần làm) do lịch chạy Claude Code điền mỗi sáng
 * bằng tools/cs-export.mjs + tools/cs-save.mjs (dùng gói Claude đã mua, không tốn API).
 */
export async function updateMetrics(day, ownUid) {
  const { from, to } = vnDayRange(day)
  const groups = await must('đọc nhóm', db.from('cs_zalo_groups').select('group_id').eq('is_tracked', true))
  const staff = new Set((await must('đọc nhân viên', db.from('cs_zalo_members').select('uid').eq('is_staff', true))).map((r) => r.uid))
  if (ownUid) staff.add(ownUid)
  let n = 0
  for (const g of groups) {
    const raw = await must('đọc tin', db.from('cs_zalo_messages').select('sender_uid,is_self,sent_at')
      .eq('group_id', g.group_id).gte('sent_at', from).lt('sent_at', to).order('sent_at').limit(5000))
    if (!raw.length) continue
    const met = dayMetrics(raw.map((m) => ({ sent_at: m.sent_at, staff: m.is_self || staff.has(m.sender_uid) })))
    // chỉ gửi cột số đo: không đè phần chữ AI đã viết
    await must('ghi số đo', db.from('cs_zalo_daily').upsert({
      group_id: g.group_id, day, customer_msgs: met.customer_msgs, staff_msgs: met.staff_msgs, unanswered: met.unanswered,
      reply_avg_min: met.reply_avg_min, reply_max_min: met.reply_max_min,
    }, { onConflict: 'group_id,day' }))
    n++
  }
  return n
}
