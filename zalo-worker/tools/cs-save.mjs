// Ghi bản tổng hợp Claude viết lên web.
//   NODE_USE_ENV_PROXY=1 node zalo-worker/tools/cs-save.mjs /tmp/cs-result.json
// File: { "day": "YYYY-MM-DD", "results": [ { group_id, summary, mood, issues:[{title,severity,unhappy,owner,reply}],
//         done:[...], advice, new_tasks:[{title, owner|null}], closed_task_ids:[...] } ] }
// Chạy lại cùng ngày vẫn an toàn: thay việc AI tạo hôm đó (chưa xong) bằng bản mới.
import { readFileSync } from 'node:fs'
import { enc, rest } from './lib.mjs'

const MOODS = ['tot', 'binh_thuong', 'chua_on', 'gap'], SEVS = ['thap', 'vua', 'cao']
const str = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export function validate(input) {
  const errs = []
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input?.day ?? '')) errs.push('day phải dạng YYYY-MM-DD')
  if (!Array.isArray(input?.results)) errs.push('results phải là mảng')
  const results = (input?.results ?? []).map((r, i) => {
    if (!r?.group_id) errs.push(`results[${i}] thiếu group_id`)
    if (!MOODS.includes(r?.mood)) errs.push(`results[${i}].mood phải là ${MOODS.join('|')}`)
    return {
      group_id: String(r?.group_id ?? ''),
      summary: str(r?.summary),
      mood: r?.mood,
      issues: (Array.isArray(r?.issues) ? r.issues : []).map((x) => ({ title: str(x?.title, 300), severity: SEVS.includes(x?.severity) ? x.severity : 'vua', unhappy: !!x?.unhappy, owner: str(x?.owner, 80) || null, reply: str(x?.reply, 1000) || null })).filter((x) => x.title),
      done: (Array.isArray(r?.done) ? r.done : []).map((x) => str(x, 300)).filter(Boolean),
      advice: str(r?.advice, 500),
      new_tasks: (Array.isArray(r?.new_tasks) ? r.new_tasks : []).map((x) => ({ title: str(x?.title, 300), owner: str(x?.owner, 80) || null })).filter((x) => x.title),
      closed_task_ids: (Array.isArray(r?.closed_task_ids) ? r.closed_task_ids : []).map(String),
    }
  })
  return { errs, day: input?.day, results }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { errs, day, results } = validate(JSON.parse(readFileSync(process.argv[2], 'utf8')))
  if (errs.length) { console.error('File sai:\n- ' + errs.join('\n- ')); process.exit(1) }
  for (const r of results) {
    const now = new Date().toISOString()
    // chỉ cột chữ: số đo do worker/cs-export đã tính, không đè
    await rest('cs_zalo_daily?on_conflict=group_id,day', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
      body: { group_id: r.group_id, day, summary: r.summary, mood: r.mood, issues: r.issues, done: r.done, advice: r.advice, model: 'claude-code', created_at: now } })
    const open = await rest(`cs_zalo_tasks?select=id&group_id=eq.${enc(r.group_id)}&status=eq.pending`)
    const ids = r.closed_task_ids.filter((id) => open.some((t) => t.id === id))
    if (ids.length) await rest(`cs_zalo_tasks?id=in.(${ids.map(enc).join(',')})`, { method: 'PATCH', prefer: 'return=minimal', body: { status: 'done', done_at: now, done_by: 'ai' } })
    await rest(`cs_zalo_tasks?group_id=eq.${enc(r.group_id)}&day=eq.${day}&source=eq.ai&status=eq.pending`, { method: 'DELETE', prefer: 'return=minimal' })
    if (r.new_tasks.length) await rest('cs_zalo_tasks', { method: 'POST', prefer: 'return=minimal', body: r.new_tasks.map((t) => ({ group_id: r.group_id, day, title: t.title, owner: t.owner, source: 'ai' })) })
    console.log(`${r.group_id}: đã ghi (${r.mood}, ${r.new_tasks.length} việc mới, đóng ${ids.length})`)
  }
  console.log(`Xong ${results.length} nhóm ngày ${day}`)
}
