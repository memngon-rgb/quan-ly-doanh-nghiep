import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'
import { config } from './config.js'
import { db, must } from './db.js'
import { dayMetrics } from './metrics.js'
import { vnDayRange, vnTime } from './time.js'

export const Summary = z.object({
  summary: z.string().describe('2-4 câu: hôm nay nhóm này trao đổi gì, tình hình ra sao'),
  mood: z.enum(['tot', 'binh_thuong', 'chua_on', 'gap']).describe('tot = khách hài lòng; chua_on = khách phàn nàn/chờ lâu/có sai sót; gap = cần chủ xử lý ngay (khách rất bực, đòi huỷ, sai đơn lớn)'),
  issues: z.array(z.object({
    title: z.string().describe('Vấn đề cụ thể, ngắn gọn'),
    severity: z.enum(['thap', 'vua', 'cao']),
    unhappy: z.boolean().describe('Khách có tỏ ra không hài lòng không'),
  })).describe('Vấn đề phát sinh: phàn nàn, sai đơn, giao trễ, hỏi chưa được trả lời...'),
  done: z.array(z.string()).describe('Việc đã làm xong trong ngày (đã giao, đã gửi báo giá, đã xác nhận đơn...)'),
  new_tasks: z.array(z.object({
    title: z.string().describe('Việc còn phải làm, bắt đầu bằng động từ'),
    owner: z.string().nullable().describe('Tên nhân viên phụ trách nếu tin nhắn có nói, không thì null'),
  })).describe('Việc MỚI phát sinh hôm nay mà chưa làm xong. Không lặp lại việc đã có trong danh sách việc đang mở'),
  closed_task_ids: z.array(z.string()).describe('id của các việc đang mở mà tin nhắn hôm nay cho thấy đã làm xong'),
  advice: z.string().describe('1-2 câu gợi ý cho chủ: nên làm gì với nhóm này. Chuỗi rỗng nếu không cần'),
})

const SYSTEM = `Bạn là trợ lý chăm sóc khách hàng của Tiệm Xôi Mềm (chuỗi xôi ở TP.HCM, bán lẻ, giao app và đặt tiệc/B2B).
Bạn đọc tin nhắn MỘT ngày của MỘT nhóm Zalo giữa Mềm và khách, rồi tổng hợp cho chủ tiệm.
- "Mềm (...)" là nhân viên/chủ tiệm. "Khách" là phía khách hàng.
- Chỉ dựa vào tin nhắn, không suy đoán thêm. Không có gì đáng kể thì để danh sách rỗng.
- Không ghi tên riêng hay số điện thoại của khách; gọi là "khách". Tên nhân viên Mềm thì được ghi.
- Viết tiếng Việt ngắn gọn, rõ việc.`

const client = () => new Anthropic({ apiKey: config.anthropicKey })

function transcript(msgs, names) {
  return msgs.map((m) => `[${vnTime(m.sent_at)}] ${m.staff ? `Mềm (${names.get(m.sender_uid) || 'NV'})` : 'Khách'}: ${m.text.slice(0, 600)}${m.quote_text ? ` (trả lời: "${m.quote_text.slice(0, 120)}")` : ''}`).join('\n')
}

/** Gọi AI tổng hợp một nhóm. Trả về null nếu không dùng được kết quả. */
async function askAI(groupName, day, text, openTasks) {
  const tasks = openTasks.length ? openTasks.map((t) => `- id=${t.id}: ${t.title} (từ ${t.day})`).join('\n') : '(không có)'
  const res = await client().beta.messages.parse({
    model: config.model,
    max_tokens: 16000,
    // Haiku không có chuyển mô hình dự phòng khi từ chối; Sonnet/Opus thì bật
    ...(config.model.startsWith('claude-haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
    output_config: { effort: 'low', format: betaZodOutputFormat(Summary) },
    system: SYSTEM,
    messages: [{ role: 'user', content: `Nhóm: ${groupName}\nNgày: ${day}\n\nViệc đang mở của nhóm:\n${tasks}\n\nTin nhắn trong ngày:\n${text}` }],
  })
  if (res.stop_reason !== 'end_turn' || !res.parsed_output) {
    console.warn(`Nhóm ${groupName}: AI không trả kết quả dùng được (${res.stop_reason})`)
    return null
  }
  return { out: res.parsed_output, model: res.model }
}

/** Tổng hợp mọi nhóm đang theo dõi cho một ngày (giờ VN). Chạy lại nhiều lần vẫn an toàn (ghi đè). */
export async function summarizeDay(day, ownUid) {
  const { from, to } = vnDayRange(day)
  const groups = await must('đọc nhóm', db.from('cs_zalo_groups').select('group_id,name').eq('is_tracked', true))
  const staff = new Set((await must('đọc nhân viên', db.from('cs_zalo_members').select('uid').eq('is_staff', true))).map((r) => r.uid))
  if (ownUid) staff.add(ownUid)
  const names = new Map((await must('đọc tên NV', db.from('cs_zalo_members').select('uid,display_name').eq('is_staff', true))).map((r) => [r.uid, r.display_name]))
  let done = 0
  for (const g of groups) {
    const raw = await must('đọc tin', db.from('cs_zalo_messages').select('sender_uid,is_self,sent_at,text,quote_text')
      .eq('group_id', g.group_id).gte('sent_at', from).lt('sent_at', to).order('sent_at').limit(2000))
    if (!raw.length) continue
    const msgs = raw.map((m) => ({ ...m, staff: m.is_self || staff.has(m.sender_uid) }))
    const met = dayMetrics(msgs)
    const row = {
      group_id: g.group_id, day, customer_msgs: met.customer_msgs, staff_msgs: met.staff_msgs, unanswered: met.unanswered,
      reply_avg_min: met.reply_avg_min, reply_max_min: met.reply_max_min, created_at: new Date().toISOString(),
    }
    if (config.anthropicKey) {
      const open = await must('đọc việc', db.from('cs_zalo_tasks').select('id,title,day').eq('group_id', g.group_id).eq('status', 'pending').lte('day', day))
      try {
        const r = await askAI(g.name, day, transcript(msgs, names), open)
        if (r) {
          const { out } = r
          Object.assign(row, { summary: out.summary, mood: out.mood, issues: out.issues, done: out.done, advice: out.advice, model: r.model })
          const ids = out.closed_task_ids.filter((id) => open.some((t) => t.id === id))
          if (ids.length) await must('đóng việc', db.from('cs_zalo_tasks').update({ status: 'done', done_at: new Date().toISOString(), done_by: 'ai' }).in('id', ids))
          // chạy lại cùng ngày: thay việc AI tạo hôm đó bằng bản mới, giữ việc người dùng đã bấm Xong
          await must('xoá việc cũ', db.from('cs_zalo_tasks').delete().eq('group_id', g.group_id).eq('day', day).eq('source', 'ai').eq('status', 'pending'))
          if (out.new_tasks.length) await must('thêm việc', db.from('cs_zalo_tasks').insert(out.new_tasks.map((t) => ({ group_id: g.group_id, day, title: t.title, owner: t.owner, source: 'ai' }))))
        }
      } catch (e) {
        if (e instanceof Anthropic.AuthenticationError) throw new Error('ANTHROPIC_API_KEY sai hoặc hết hạn')
        console.error(`Nhóm ${g.name}: lỗi AI`, e.message)
      }
    } else {
      row.summary = `${met.customer_msgs} tin khách, ${met.staff_msgs} tin Mềm. (Chưa có khoá AI nên chưa tóm tắt nội dung.)`
      row.mood = met.unanswered ? 'chua_on' : 'binh_thuong'
    }
    await must('ghi tổng hợp', db.from('cs_zalo_daily').upsert(row, { onConflict: 'group_id,day' }))
    done++
  }
  console.log(`Tổng hợp ${day}: ${done} nhóm có tin`)
  return done
}
