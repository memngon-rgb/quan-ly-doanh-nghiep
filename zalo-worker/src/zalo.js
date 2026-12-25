import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { Zalo, LoginQRCallbackEventType, ThreadType } from 'zca-js'
import { config } from './config.js'
import { db, must, setStatus } from './db.js'
import { toRow } from './message.js'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Đăng nhập Zalo cá nhân.
 * 1) Có session.json (lần trước đã quét QR) → đăng nhập lại bằng cookie, không cần quét.
 * 2) Không có hoặc hết hạn → tạo QR, đưa ảnh QR lên web (Marketing → Chăm sóc khách hàng) và lưu qr.png.
 *    Mở Zalo trên điện thoại → Quét mã QR. Cookie lưu vào session.json NGAY TRÊN MÁY NÀY, không gửi lên web.
 */
export async function login({ forceQR = false } = {}) {
  const zalo = new Zalo({ selfListen: true, checkUpdate: false, logging: false })
  if (!forceQR && existsSync(config.sessionFile)) {
    try {
      const api = await zalo.login(JSON.parse(readFileSync(config.sessionFile, 'utf8')))
      console.log('Đăng nhập lại bằng phiên đã lưu: OK')
      return api
    } catch (e) {
      console.warn('Phiên đã lưu không dùng được, chuyển sang quét QR:', e.message)
    }
  }
  const api = await zalo.loginQR({ qrPath: 'qr.png' }, async (ev) => {
    switch (ev.type) {
      case LoginQRCallbackEventType.QRCodeGenerated:
        await ev.actions.saveToFile('qr.png')
        await setStatus({ state: 'need_qr', qr_image: 'data:image/png;base64,' + ev.data.image, message: 'Mở Zalo trên điện thoại → Quét mã QR này' })
        console.log('Cần quét QR: mở web Marketing → Chăm sóc khách hàng, hoặc mở file qr.png trên máy này.')
        break
      case LoginQRCallbackEventType.QRCodeExpired:
        console.log('QR hết hạn, tạo QR mới')
        ev.actions.retry()
        break
      case LoginQRCallbackEventType.QRCodeScanned:
        await setStatus({ message: `Đã quét bởi ${ev.data.display_name}, bấm Đăng nhập trên điện thoại` })
        break
      case LoginQRCallbackEventType.QRCodeDeclined:
        await setStatus({ message: 'Đã từ chối trên điện thoại. Tạo QR mới...' })
        ev.actions.retry()
        break
      case LoginQRCallbackEventType.GotLoginInfo:
        writeFileSync(config.sessionFile, JSON.stringify({ cookie: ev.data.cookie, imei: ev.data.imei, userAgent: ev.data.userAgent }))
        console.log('Đã lưu phiên vào', config.sessionFile)
        break
    }
  })
  return api
}

/** Lấy TÊN mọi nhóm đang tham gia (chưa đọc tin). Nhóm mới mặc định không theo dõi. */
export async function syncGroups(api) {
  const all = await withTimeout(api.getAllGroups(), 30_000, 'đọc danh sách nhóm')
  const ids = Object.keys(all.gridVerMap ?? {})
  const rows = []
  for (let i = 0; i < ids.length; i += 50) {
    const info = await withTimeout(api.getGroupInfo(ids.slice(i, i + 50)), 30_000, 'đọc thông tin nhóm')
    for (const [id, g] of Object.entries(info.gridInfoMap ?? {})) {
      rows.push({ group_id: id, name: g.name ?? '', avatar: g.avt || g.fullAvt || null, total_member: g.totalMember ?? null, updated_at: new Date().toISOString() })
    }
    await sleep(800)
  }
  // Không gửi is_tracked: giữ nguyên lựa chọn trên web
  for (let i = 0; i < rows.length; i += 200) await must('ghi nhóm', db.from('cs_zalo_groups').upsert(rows.slice(i, i + 200), { onConflict: 'group_id' }))
  console.log(`Đã cập nhật ${rows.length} nhóm`)
  return rows.length
}

/** Trạng thái theo dõi + danh sách nhân viên, đọc lại mỗi phút từ web. */
export class Registry {
  tracked = new Set()
  staff = new Set()
  async refresh(ownUid) {
    const [g, m] = await Promise.all([
      must('đọc nhóm', db.from('cs_zalo_groups').select('group_id').eq('is_tracked', true)),
      must('đọc nhân viên', db.from('cs_zalo_members').select('uid').eq('is_staff', true)),
    ])
    const before = this.tracked
    this.tracked = new Set(g.map((r) => r.group_id))
    this.staff = new Set(m.map((r) => r.uid))
    if (ownUid) this.staff.add(ownUid)
    return [...this.tracked].filter((id) => !before.has(id))   // nhóm vừa được chọn
  }
}

/** Ghi tin (bỏ qua tin đã có), cập nhật người gửi và mốc giờ của nhóm. */
export async function saveMessages(rows, reg) {
  if (!rows.length) return
  const members = new Map()
  for (const r of rows) if (r._name) members.set(r.sender_uid, { uid: r.sender_uid, display_name: r._name, updated_at: new Date().toISOString() })
  const clean = rows.map(({ _name, ...r }) => r)
  await must('ghi tin', db.from('cs_zalo_messages').upsert(clean, { onConflict: 'msg_id', ignoreDuplicates: true }))
  if (members.size) await must('ghi người gửi', db.from('cs_zalo_members').upsert([...members.values()], { onConflict: 'uid' }))
  const byGroup = new Map()
  for (const r of clean) {
    const g = byGroup.get(r.group_id) ?? {}
    const staff = r.is_self || reg.staff.has(r.sender_uid)
    const k = staff ? 'last_staff_msg_at' : 'last_customer_msg_at'
    if (!g[k] || r.sent_at > g[k]) g[k] = r.sent_at
    if (!g.last_msg_at || r.sent_at > g.last_msg_at) g.last_msg_at = r.sent_at
    byGroup.set(r.group_id, g)
  }
  for (const [id, g] of byGroup) {
    const cur = (await must('đọc nhóm', db.from('cs_zalo_groups').select('last_msg_at,last_customer_msg_at,last_staff_msg_at').eq('group_id', id).maybeSingle())) ?? {}
    const patch = {}
    for (const k of Object.keys(g)) if (!cur[k] || g[k] > cur[k]) patch[k] = g[k]
    if (Object.keys(patch).length) await must('cập nhật nhóm', db.from('cs_zalo_groups').update(patch).eq('group_id', id))
  }
}

/** Hết giờ thì báo lỗi, để một lệnh Zalo treo không làm đứng cả chương trình. */
export function withTimeout(p, ms, label) {
  let t
  return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${label}: quá ${ms / 1000}s không trả lời`)), ms) })]).finally(() => clearTimeout(t))
}

/**
 * Đọc tin cũ của nhóm vừa được chọn từ kho tin của Zalo (getCloudMessage, mỗi trang 50 tin).
 * Đọc lùi tối đa HISTORY_PAGES trang hoặc tới HISTORY_DAYS ngày trước, cái nào tới trước.
 */
export async function backfill(api, groupId, reg) {
  const since = Date.now() - config.historyDays * 86400_000
  let page = null, total = 0
  try {
    for (let i = 0; i < config.historyPages; i++) {
      const next = await withTimeout(page ? api.getCloudMessage(groupId, page.lastMsgId, { isOld: page.isOld }) : api.getCloudMessage(groupId), 20_000, 'đọc tin cũ')
      const rows = (next.groupMsgs ?? []).map(toRow).filter((r) => r.group_id === groupId && Date.parse(r.sent_at) >= since)
      await saveMessages(rows, reg)
      total += rows.length
      const oldest = Math.min(...(next.groupMsgs ?? []).map((m) => Number(m.data.ts)))
      if (!next.hasMore || !next.groupMsgs?.length || oldest < since || next.lastMsgId === page?.lastMsgId) break
      page = next
      await sleep(700)
    }
    console.log(`Nhóm ${groupId}: đọc lại ${total} tin cũ`)
  } catch (e) {
    if (e?.code === -69) console.log(`Nhóm ${groupId}: đọc lại ${total} tin cũ (hết tin)`)
    else console.warn(`Nhóm ${groupId}: không đọc được tin cũ (${e.message}). Tin mới vẫn được ghi.`)
  }
}

/** Nghe tin mới realtime. Chỉ ghi tin của nhóm đang theo dõi. */
export function listen(api, reg, onClosed) {
  const l = api.listener
  l.on('message', (msg) => {
    if (msg.type !== ThreadType.Group || !reg.tracked.has(String(msg.threadId))) return
    saveMessages([toRow(msg)], reg).catch((e) => console.error('Lỗi ghi tin:', e.message))
  })
  l.on('connected', () => console.log('Đang nghe tin nhắn Zalo'))
  l.on('closed', (code, reason) => onClosed(code, reason))
  l.on('error', (e) => console.error('Lỗi kết nối Zalo:', e?.message ?? e))
  l.start({ retryOnClose: true })
  return l
}
