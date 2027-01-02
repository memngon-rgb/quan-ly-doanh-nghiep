import { loadTable, saveTable, uid } from '../../../core/demo'
import { isDemo, sb } from '../../../core/supabase'
import type { Content, Rule, Status } from './logic'

const SAMPLE: Content[] = [{
  id: 'mau-1', code: 1, channel: 'mem_chinh', publish_date: '2099-01-01', format: 'Kể chuyện', problem: 'Vấn đề mẫu', idea: 'Bài minh họa', goal: 'Nhận diện',
  hook: 'Câu mở minh họa', body: 'Nội dung minh họa [HỎI BẾP: câu hỏi mẫu]', ending: 'Câu kết minh họa', status: 'cho_duyet', feedback: '', ai_score: 7, ai_reason: 'Dữ liệu minh họa',
}]
interface Log { content_id: string; from_status: Status; to_status: Status; reasons: string[]; note: string; decided_at: string }

/** Bản xem thử trên máy dev đọc kịch bản thật từ mau-bao-cao/ (git bỏ qua). Nơi khác dùng dữ liệu minh họa. */
async function demoSeed(): Promise<void> {
  if (localStorage.getItem('qltc-demo-v1:mkt_content')) return
  let seed: { content: Content[]; rules: Rule[] } = { content: SAMPLE, rules: [] }
  if (import.meta.env.DEV) {
    try { const r = await fetch('/mau-bao-cao/content-seed.json'); if (r.ok) seed = await r.json() } catch { /* dùng dữ liệu minh họa */ }
  }
  saveTable('mkt_content', seed.content)
  saveTable('mkt_content_rules', seed.rules)
}

export async function loadContent(): Promise<{ rows: Content[]; rules: Rule[] }> {
  if (isDemo) {
    await demoSeed()
    return { rows: loadTable<Content>('mkt_content', () => SAMPLE), rules: loadTable<Rule>('mkt_content_rules', () => []) }
  }
  const [c, r] = await Promise.all([
    sb().from('mkt_content').select('id,code,channel,publish_date,format,problem,idea,goal,hook,body,ending,status,feedback,ai_score,ai_reason').order('publish_date', { ascending: false }).limit(1000),
    sb().from('mkt_content_rules').select('id,text,evidence,status').order('created_at'),
  ])
  if (c.error) throw c.error
  if (r.error) throw r.error
  return { rows: c.data as Content[], rules: r.data as Rule[] }
}

export async function decide(c: Content, to: Status, reasons: string[] = [], note = ''): Promise<void> {
  if (isDemo) {
    const feedback = to === 'can_sua' || to === 'bo' ? [reasons.join(', '), note].filter(Boolean).join('. ') : c.feedback
    saveTable('mkt_content', loadTable<Content>('mkt_content', () => SAMPLE).map((x) => (x.id === c.id ? { ...x, status: to, feedback } : x)))
    saveTable<Log>('mkt_content_decisions', [...loadTable<Log>('mkt_content_decisions', () => []), { content_id: c.id, from_status: c.status, to_status: to, reasons, note, decided_at: new Date().toISOString() }])
    return
  }
  const { error } = await sb().rpc('mkt_content_decide', { p_id: c.id, p_from: c.status, p_to: to, p_reasons: reasons, p_note: note })
  if (error) throw error
}

export async function saveScript(id: string, patch: Pick<Content, 'hook' | 'body' | 'ending'>): Promise<void> {
  if (isDemo) { saveTable('mkt_content', loadTable<Content>('mkt_content', () => SAMPLE).map((x) => (x.id === id ? { ...x, ...patch } : x))); return }
  const { error } = await sb().from('mkt_content').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id)
  if (error) throw error
}

export async function setRule(r: { id?: string; text: string; status: Rule['status'] }): Promise<void> {
  if (isDemo) {
    const rows = loadTable<Rule>('mkt_content_rules', () => [])
    saveTable('mkt_content_rules', r.id ? rows.map((x) => (x.id === r.id ? { ...x, status: r.status } : x)) : [...rows, { id: uid(), text: r.text, evidence: '', status: r.status }])
    return
  }
  const { error } = r.id ? await sb().from('mkt_content_rules').update({ status: r.status }).eq('id', r.id) : await sb().from('mkt_content_rules').insert({ text: r.text, status: r.status })
  if (error) throw error
}

export async function moveDate(id: string, publish_date: string): Promise<void> {
  if (isDemo) { saveTable('mkt_content', loadTable<Content>('mkt_content', () => SAMPLE).map((x) => (x.id === id ? { ...x, publish_date } : x))); return }
  const { error } = await sb().from('mkt_content').update({ publish_date, updated_at: new Date().toISOString() }).eq('id', id)
  if (error) throw error
}
