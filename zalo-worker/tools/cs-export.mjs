// In tin nhắn một ngày (giờ VN) của các nhóm đang theo dõi, để Claude đọc và tổng hợp.
//   NODE_USE_ENV_PROXY=1 node zalo-worker/tools/cs-export.mjs 2026-12-25 > /tmp/cs.json
// Người của Mềm ghi "Tên (Mềm)"; người khác ghi tên Zalo (AI không được chép tên khách vào bản tổng hợp). Số điện thoại đã che sẵn khi lưu.
import { all, enc, rest } from './lib.mjs'
import { dayMetrics } from '../src/metrics.js'
import { addDays, vnDay, vnDayRange, vnTime } from '../src/time.js'

const day = process.argv[2] || addDays(vnDay(Date.now()), -1)
const { from, to } = vnDayRange(day)
try {
  const [st] = await rest('cs_zalo_status?select=own_uid,state,last_seen&id=eq.1')
  const groups = await rest('cs_zalo_groups?select=group_id,name&is_tracked=eq.true&order=name')
  const members = await all('cs_zalo_members?select=uid,display_name,is_staff', 'uid')
  const staff = new Map(members.filter((m) => m.is_staff).map((m) => [m.uid, m.display_name]))
  const names = new Map(members.map((m) => [m.uid, m.display_name]))
  const out = []
  for (const g of groups) {
    const msgs = await all(`cs_zalo_messages?select=msg_id,sender_uid,is_self,sent_at,text,quote_text&group_id=eq.${enc(g.group_id)}&sent_at=gte.${enc(from)}&sent_at=lt.${enc(to)}`, 'sent_at,msg_id')
    if (!msgs.length) continue
    const isStaff = (m) => m.is_self || staff.has(m.sender_uid) || m.sender_uid === st?.own_uid
    const tasks = await rest(`cs_zalo_tasks?select=id,title,day,owner&group_id=eq.${enc(g.group_id)}&status=eq.pending&day=lte.${day}&order=day`)
    out.push({
      group_id: g.group_id,
      name: g.name,
      metrics: dayMetrics(msgs.map((m) => ({ sent_at: m.sent_at, staff: isStaff(m) }))),
      open_tasks: tasks,
      transcript: msgs.map((m) => `[${vnTime(m.sent_at)}] ${isStaff(m) ? `${m.is_self ? 'Chủ' : staff.get(m.sender_uid) || 'NV'} (Mềm)` : names.get(m.sender_uid) || 'Thành viên'}: ${m.text.slice(0, 800)}${m.quote_text ? ` (trả lời: "${m.quote_text.slice(0, 150)}")` : ''}`).join('\n'),
    })
  }
  console.log(JSON.stringify({ day, worker: st ?? null, tracked: groups.length, groups: out }, null, 1))
} catch (e) {
  if (e.code === 'PGRST205' || e.code === '42P01') console.log(JSON.stringify({ day, error: 'no_table', message: 'Chưa chạy 0055_cs_zalo.sql' }))
  else { console.error(e.message); process.exit(1) }
}
