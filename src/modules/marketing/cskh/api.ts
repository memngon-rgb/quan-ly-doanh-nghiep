import { loadTable, saveTable, uid } from '../../../core/demo'
import { addDays, today } from '../../../core/format'
import { isDemo, sb } from '../../../core/supabase'

/** Bảng do zalo-worker ghi (xem supabase/migrations/0055_cs_zalo.sql và zalo-worker/README.md). */
export interface ZaloStatus {
  state: 'offline' | 'need_qr' | 'online' | 'error'
  qr_image: string | null
  account_name: string | null
  own_uid: string | null
  message: string | null
  request: string | null
  last_seen: string | null
}
export interface ZaloGroup {
  group_id: string
  name: string
  avatar: string | null
  total_member: number | null
  is_tracked: boolean
  last_msg_at: string | null
  last_customer_msg_at: string | null
  last_staff_msg_at: string | null
}
export interface ZaloMember { uid: string; display_name: string; is_staff: boolean }
export interface Issue {
  title: string
  severity: 'thap' | 'vua' | 'cao'
  unhappy: boolean
  owner?: string | null
  /** tin nhắn AI gợi ý để chủ gửi vào nhóm */
  reply?: string | null
}
export interface DailySummary {
  group_id: string
  day: string
  summary: string
  mood: 'tot' | 'binh_thuong' | 'chua_on' | 'gap'
  issues: Issue[]
  done: string[]
  advice: string
  customer_msgs: number
  staff_msgs: number
  unanswered: number
  reply_avg_min: number | null
  reply_max_min: number | null
}
export interface CsTask {
  id: string
  group_id: string
  day: string
  title: string
  owner: string | null
  status: 'pending' | 'done'
  source: 'ai' | 'manual'
  done_at: string | null
}
export interface ZaloMessage { msg_id: string; group_id: string; sender_uid: string; is_self: boolean; sent_at: string; text: string }

export interface CsData {
  status: ZaloStatus | null
  groups: ZaloGroup[]
  daily: DailySummary[]
  tasks: CsTask[]
  /** false = chưa chạy 0055_cs_zalo.sql */
  hasTable: boolean
}

const missing = (e: { code?: string } | null) => !!e && (e.code === 'PGRST205' || e.code === '42P01')

/* ---------- Dữ liệu mẫu cho chế độ demo ---------- */
const now = Date.now()
const ago = (min: number) => new Date(now - min * 60_000).toISOString()
const D = today()
const demoGroups = (): ZaloGroup[] => [
  { group_id: 'g1', name: 'Mềm x Cty ABC – cơm trưa VP', avatar: null, total_member: 8, is_tracked: true, last_msg_at: ago(35), last_customer_msg_at: ago(35), last_staff_msg_at: ago(90) },
  { group_id: 'g2', name: 'Tiệc tất niên Trường Mầm non Hoa Sen', avatar: null, total_member: 5, is_tracked: true, last_msg_at: ago(20), last_customer_msg_at: ago(60), last_staff_msg_at: ago(20) },
  { group_id: 'g3', name: 'Mềm – Đại lý Q7', avatar: null, total_member: 4, is_tracked: true, last_msg_at: ago(300), last_customer_msg_at: ago(320), last_staff_msg_at: ago(300) },
  { group_id: 'g4', name: 'Hội phụ huynh lớp 3A', avatar: null, total_member: 41, is_tracked: false, last_msg_at: null, last_customer_msg_at: null, last_staff_msg_at: null },
  { group_id: 'g5', name: 'Gia đình', avatar: null, total_member: 9, is_tracked: false, last_msg_at: null, last_customer_msg_at: null, last_staff_msg_at: null },
]
const demoDaily = (): DailySummary[] => [
  { group_id: 'g1', day: D, mood: 'chua_on', summary: 'Khách đặt 40 phần xôi cho thứ 6, hỏi lại giá và hoá đơn VAT. Sáng nay giao trễ 20 phút, khách nhắc nhẹ.', issues: [{ title: 'Giao trễ 20 phút sáng nay', severity: 'vua', unhappy: true, owner: 'Lan', reply: 'Dạ Mềm xin lỗi chị vì sáng nay giao trễ 20 phút ạ. Đơn thứ 6 bên em sẽ cho xe đi sớm hơn 30 phút để đảm bảo đúng giờ nha chị.' }, { title: 'Hỏi hoá đơn VAT chưa được trả lời', severity: 'vua', unhappy: false, owner: null, reply: 'Dạ bên Mềm xuất được VAT ạ. Chị gửi giúp em tên công ty, MST và email nhận hoá đơn, trong hôm nay em gửi chị nha.' }], done: ['Đã xác nhận đơn 40 phần thứ 6'], advice: 'Xin lỗi khách về giao trễ và gửi hoá đơn VAT trong hôm nay.', customer_msgs: 14, staff_msgs: 6, unanswered: 1, reply_avg_min: 22, reply_max_min: 55 },
  { group_id: 'g2', day: D, mood: 'tot', summary: 'Chốt menu tiệc 120 phần ngày 28/12, khách khen mẫu thử.', issues: [], done: ['Đã gửi báo giá', 'Đã chốt menu'], advice: '', customer_msgs: 9, staff_msgs: 11, unanswered: 0, reply_avg_min: 6, reply_max_min: 14 },
  { group_id: 'g3', day: D, mood: 'binh_thuong', summary: 'Đại lý báo số lượng đặt cho ngày mai.', issues: [], done: ['Đã nhận số lượng ngày mai'], advice: '', customer_msgs: 3, staff_msgs: 2, unanswered: 0, reply_avg_min: 9, reply_max_min: 9 },
  { group_id: 'g1', day: addDays(D, -1), mood: 'binh_thuong', summary: 'Khách hỏi thực đơn tuần sau.', issues: [], done: ['Đã gửi thực đơn'], advice: '', customer_msgs: 5, staff_msgs: 4, unanswered: 0, reply_avg_min: 12, reply_max_min: 20 },
]
const demoTasks = (): CsTask[] => [
  { id: 't1', group_id: 'g1', day: D, title: 'Gửi hoá đơn VAT đơn tuần trước', owner: 'Lan', status: 'pending', source: 'ai', done_at: null },
  { id: 't2', group_id: 'g1', day: D, title: 'Xin lỗi khách vì giao trễ', owner: null, status: 'pending', source: 'ai', done_at: null },
  { id: 't3', group_id: 'g2', day: addDays(D, -2), title: 'Gửi mẫu thử 3 vị xôi', owner: 'Thuận', status: 'done', source: 'ai', done_at: ago(1440) },
  { id: 't4', group_id: 'g2', day: D, title: 'Đặt cọc 30% tiệc 28/12', owner: null, status: 'pending', source: 'ai', done_at: null },
]
const demoMembers = (): ZaloMember[] => [
  { uid: 'me', display_name: 'Thuận (tài khoản chính)', is_staff: true },
  { uid: 'u2', display_name: 'Lan Mềm', is_staff: true },
  { uid: 'u3', display_name: 'Khách 1', is_staff: false },
  { uid: 'u4', display_name: 'Khách 2', is_staff: false },
]
const demoStatus = (): ZaloStatus[] => [{ state: 'online', qr_image: null, account_name: 'Thuận (demo)', own_uid: 'me', message: null, request: null, last_seen: ago(0.5) }]

/* ---------- Đọc ---------- */
export async function loadCs(from: string, to: string): Promise<CsData> {
  if (isDemo) {
    return {
      status: loadTable('cs_zalo_status', demoStatus)[0],
      groups: loadTable('cs_zalo_groups', demoGroups),
      daily: loadTable('cs_zalo_daily', demoDaily).filter((d) => d.day >= from && d.day <= to),
      tasks: loadTable('cs_zalo_tasks', demoTasks),
      hasTable: true,
    }
  }
  const [st, g, d, t] = await Promise.all([
    sb().from('cs_zalo_status').select('state,qr_image,account_name,own_uid,message,request,last_seen').eq('id', 1).maybeSingle(),
    sb().from('cs_zalo_groups').select('group_id,name,avatar,total_member,is_tracked,last_msg_at,last_customer_msg_at,last_staff_msg_at').order('name'),
    sb().from('cs_zalo_daily').select('group_id,day,summary,mood,issues,done,advice,customer_msgs,staff_msgs,unanswered,reply_avg_min,reply_max_min').gte('day', from).lte('day', to),
    // việc đang mở (mọi ngày) + việc xong trong khoảng đang xem
    sb().from('cs_zalo_tasks').select('id,group_id,day,title,owner,status,source,done_at').or(`status.eq.pending,day.gte.${from}`).order('day', { ascending: false }).limit(1000),
  ])
  if (missing(st.error) || missing(g.error)) return { status: null, groups: [], daily: [], tasks: [], hasTable: false }
  for (const r of [st, g, d, t]) if (r.error) throw r.error
  return { status: st.data as ZaloStatus | null, groups: g.data as ZaloGroup[], daily: d.data as DailySummary[], tasks: t.data as CsTask[], hasTable: true }
}

export async function loadMembers(): Promise<ZaloMember[]> {
  if (isDemo) return loadTable('cs_zalo_members', demoMembers)
  const { data, error } = await sb().from('cs_zalo_members').select('uid,display_name,is_staff').order('is_staff', { ascending: false }).order('display_name').limit(2000)
  if (error) throw error
  return data as ZaloMember[]
}

export async function loadMessages(groupId: string, limit = 80): Promise<ZaloMessage[]> {
  if (isDemo) {
    const t = (m: number) => ago(m)
    return [
      { msg_id: '1', group_id: groupId, sender_uid: 'u3', is_self: false, sent_at: t(95), text: 'Shop ơi thứ 6 cho chị 40 phần xôi thịt nướng nhé' },
      { msg_id: '2', group_id: groupId, sender_uid: 'me', is_self: true, sent_at: t(90), text: 'Dạ em ghi nhận 40 phần, 10h30 giao chị nha' },
      { msg_id: '3', group_id: groupId, sender_uid: 'u3', is_self: false, sent_at: t(40), text: 'Sáng nay giao trễ 20p đó em' },
      { msg_id: '4', group_id: groupId, sender_uid: 'u4', is_self: false, sent_at: t(35), text: 'Bên em xuất VAT được không? Gọi chị 090****567' },
    ].filter(() => groupId === 'g1')
  }
  const { data, error } = await sb().from('cs_zalo_messages').select('msg_id,group_id,sender_uid,is_self,sent_at,text').eq('group_id', groupId).order('sent_at', { ascending: false }).limit(limit)
  if (error) throw error
  return (data as ZaloMessage[]).reverse()
}

/* ---------- Ghi ---------- */
function demoPatch<T>(table: string, seed: () => T[], match: (r: T) => boolean, patch: Partial<T>) {
  saveTable(table, loadTable(table, seed).map((r) => (match(r) ? { ...r, ...patch } : r)))
}

/** Nhờ worker: 'relogin' | 'sync' | 'summary:YYYY-MM-DD' (tính lại số đo ngày đó). Worker làm trong vòng 1 phút. */
export async function requestWorker(request: string): Promise<void> {
  if (isDemo) return
  const { error } = await sb().from('cs_zalo_status').update({ request }).eq('id', 1)
  if (error) throw error
}

/** Gửi tin vào nhóm qua worker (trong khoảng 10 giây). Mỗi lần một tin. */
export async function sendToGroup(groupId: string, text: string): Promise<void> {
  if (isDemo) return
  const { data, error } = await sb().from('cs_zalo_status').select('request').eq('id', 1).single()
  if (error) throw error
  if (data?.request) throw new Error('Đang xử lý yêu cầu trước, chờ khoảng 10 giây rồi bấm gửi lại.')
  const { error: e2 } = await sb().from('cs_zalo_status').update({ request: 'send:' + JSON.stringify({ g: groupId, t: text }) }).eq('id', 1)
  if (e2) throw e2
}

export async function setTracked(groupId: string, is_tracked: boolean): Promise<void> {
  if (isDemo) return demoPatch('cs_zalo_groups', demoGroups, (g) => g.group_id === groupId, { is_tracked })
  const { error } = await sb().from('cs_zalo_groups').update({ is_tracked }).eq('group_id', groupId)
  if (error) throw error
}

export async function setStaff(uidv: string, is_staff: boolean): Promise<void> {
  if (isDemo) return demoPatch('cs_zalo_members', demoMembers, (m) => m.uid === uidv, { is_staff })
  const { error } = await sb().from('cs_zalo_members').update({ is_staff }).eq('uid', uidv)
  if (error) throw error
}

export async function setTaskDone(id: string, done: boolean, by: string): Promise<void> {
  const patch = { status: done ? 'done' : 'pending', done_at: done ? new Date().toISOString() : null, done_by: done ? by : null } as const
  if (isDemo) return demoPatch<CsTask>('cs_zalo_tasks', demoTasks, (t) => t.id === id, { status: patch.status, done_at: patch.done_at })
  const { error } = await sb().from('cs_zalo_tasks').update(patch).eq('id', id)
  if (error) throw error
}

export async function addTask(groupId: string, title: string): Promise<void> {
  const row = { group_id: groupId, day: today(), title, owner: null, source: 'manual' as const }
  if (isDemo) { saveTable('cs_zalo_tasks', [{ ...row, id: uid(), status: 'pending', done_at: null }, ...loadTable('cs_zalo_tasks', demoTasks)]); return }
  const { error } = await sb().from('cs_zalo_tasks').insert(row)
  if (error) throw error
}
