import { db, must, setStatus } from './db.js'
import { updateMetrics } from './summary.js'
import { addDays, vnDay } from './time.js'
import { Registry, backfill, listen, login, syncGroups } from './zalo.js'

/**
 * Chương trình chạy 24/7:
 *  - đăng nhập Zalo (QR lần đầu, sau đó tự đăng nhập lại bằng phiên đã lưu)
 *  - cập nhật danh sách nhóm; chỉ đọc tin của nhóm được chọn trên web
 *  - mỗi phút: báo "còn sống", đọc lựa chọn mới trên web, làm việc web nhờ (đăng nhập lại, cập nhật số đo, đọc lại nhóm)
 *  - mỗi 15 phút: cập nhật số đo hôm nay (thời gian trả lời...). Phần tóm tắt AI do lịch Claude Code chạy mỗi sáng.
 */
const reg = new Registry()
let api = null, listener = null, ownUid = null, lastMetrics = 0, busy = false

async function connect(forceQR = false) {
  listener?.stop()
  api = await login({ forceQR })
  ownUid = api.getOwnId()
  let name = null
  try { name = (await api.fetchAccountInfo())?.profile?.displayName ?? null } catch { /* không bắt buộc */ }
  await setStatus({ state: 'online', qr_image: null, own_uid: ownUid, account_name: name, message: null, last_seen: new Date().toISOString() })
  await must('ghi chủ tài khoản', db.from('cs_zalo_members').upsert({ uid: ownUid, display_name: name ?? 'Tài khoản chính', is_staff: true }, { onConflict: 'uid' }))
  await syncGroups(api)
  for (const id of await reg.refresh(ownUid)) await backfill(api, id, reg)
  listener = listen(api, reg, async (code, reason) => {
    console.warn('Mất kết nối Zalo', code, reason)
    // 3000/3003: tài khoản vừa mở Zalo Web ở nơi khác nên bị đá ra
    await setStatus({ state: 'error', message: code === 3000 || code === 3003
      ? 'Bị ngắt vì tài khoản vừa mở Zalo Web ở nơi khác. Đang tự kết nối lại...'
      : `Mất kết nối (${code}). Đang tự kết nối lại...` }).catch(() => {})
    setTimeout(() => connect().catch(fail), 60_000)
  })
}

async function fail(e) {
  console.error('Lỗi:', e.message)
  await setStatus({ state: 'error', message: e.message }).catch(() => {})
}

async function tick() {
  if (busy || !api) return
  busy = true
  try {
    await setStatus({ last_seen: new Date().toISOString() })
    for (const id of await reg.refresh(ownUid)) await backfill(api, id, reg)
    const st = await must('đọc yêu cầu', db.from('cs_zalo_status').select('request').eq('id', 1).single())
    const req = st.request
    if (req) {
      await setStatus({ request: null })
      if (req === 'relogin') await connect(true)
      else if (req === 'sync') await syncGroups(api)
      else if (req.startsWith('summary:')) await updateMetrics(req.slice(8), ownUid)
    }
    if (Date.now() - lastMetrics >= 15 * 60_000) {
      const today = vnDay(Date.now())
      await updateMetrics(today, ownUid)
      // vừa qua nửa đêm: chốt số hôm qua
      if (lastMetrics && vnDay(lastMetrics) !== today) await updateMetrics(addDays(today, -1), ownUid)
      lastMetrics = Date.now()
    }
  } catch (e) {
    await fail(e)
  } finally {
    busy = false
  }
}

async function main() {
  console.log('Mềm Zalo worker đang khởi động...')
  await connect()
  await updateMetrics(addDays(vnDay(Date.now()), -1), ownUid).catch(fail)
  setInterval(tick, 60_000)
}

process.on('SIGINT', async () => { await setStatus({ state: 'offline', message: 'Đã tắt chương trình' }).catch(() => {}); process.exit(0) })
process.on('SIGTERM', async () => { await setStatus({ state: 'offline', message: 'Đã tắt chương trình' }).catch(() => {}); process.exit(0) })
main().catch(async (e) => { await fail(e); process.exit(1) })
