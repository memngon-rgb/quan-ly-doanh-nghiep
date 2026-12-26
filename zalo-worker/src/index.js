import { ThreadType } from 'zca-js'
import { db, must, setStatus } from './db.js'
import { updateMetrics } from './summary.js'
import { addDays, vnDay } from './time.js'
import { Registry, backfill, listen, login, syncGroups, withTimeout } from './zalo.js'

/**
 * Chương trình chạy 24/7:
 *  - đăng nhập Zalo (QR lần đầu, sau đó tự đăng nhập lại bằng phiên đã lưu)
 *  - cập nhật danh sách nhóm; chỉ đọc tin của nhóm được chọn trên web
 *  - mỗi 10 giây: làm việc web nhờ (gửi tin trả lời, đăng nhập lại, cập nhật số đo, đọc lại nhóm)
 *  - mỗi phút: báo "còn sống", đọc nhóm vừa được chọn
 *  - mỗi 15 phút: cập nhật số đo hôm nay
 */
const reg = new Registry()
let api = null, listener = null, ownUid = null, busy = false
let lastBeat = 0, lastMetrics = 0, inError = false

async function connect(forceQR = false) {
  listener?.stop()
  api = await login({ forceQR })
  ownUid = api.getOwnId()
  let name = null
  try { name = (await withTimeout(api.fetchAccountInfo(), 20_000, 'đọc tài khoản'))?.profile?.displayName ?? null } catch { /* không bắt buộc */ }
  await setStatus({ state: 'online', qr_image: null, own_uid: ownUid, account_name: name, message: null, last_seen: new Date().toISOString() })
  inError = false
  await must('ghi chủ tài khoản', db.from('cs_zalo_members').upsert({ uid: ownUid, display_name: name ?? 'Tài khoản chính', is_staff: true }, { onConflict: 'uid' }))
  // nghe tin mới TRƯỚC, đọc tin cũ sau (đọc tin cũ chậm cũng không mất tin mới)
  listener = listen(api, reg, async (code, reason) => {
    console.warn('Mất kết nối Zalo', code, reason)
    inError = true
    await setStatus({ state: 'error', message: code === 3000 || code === 3003
      ? 'Bị ngắt vì tài khoản vừa mở Zalo Web ở nơi khác. Đang tự kết nối lại...'
      : `Mất kết nối (${code}). Đang tự kết nối lại...` }).catch(() => {})
    setTimeout(() => connect().catch(fail), 60_000)
  })
  await reg.refresh(ownUid).catch(() => {})
  await syncGroups(api).catch(fail)
  for (const id of reg.tracked) await backfill(api, id, reg)
}

async function fail(e) {
  console.error('Lỗi:', e.message)
  inError = true
  await setStatus({ state: 'error', message: e.message }).catch(() => {})
}

/** Gửi tin trả lời vào nhóm theo yêu cầu từ web: request = 'send:' + JSON {g, t} */
async function sendFromWeb(raw) {
  const { g, t } = JSON.parse(raw)
  if (!g || !t || !reg.tracked.has(String(g))) throw new Error('chỉ gửi được vào nhóm đang theo dõi')
  await withTimeout(api.sendMessage({ msg: String(t).slice(0, 2000) }, String(g), ThreadType.Group), 20_000, 'gửi tin')
  console.log(`Đã gửi tin vào nhóm ${g}`)
}

async function tick() {
  if (busy || !api) return
  busy = true
  try {
    const now = Date.now()
    const st = await must('đọc yêu cầu', db.from('cs_zalo_status').select('request').eq('id', 1).single())
    const req = st.request
    if (req) {
      await setStatus({ request: null })
      if (req === 'relogin') await connect(true)
      else if (req === 'sync') await syncGroups(api)
      else if (req.startsWith('summary:')) await updateMetrics(req.slice(8), ownUid)
      else if (req.startsWith('send:')) {
        try { await sendFromWeb(req.slice(5)); await setStatus({ message: `Đã gửi tin lúc ${new Date().toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}` }) }
        catch (e) { await setStatus({ message: 'Gửi tin lỗi: ' + e.message }) }
      }
    }
    if (now - lastBeat >= 60_000) {
      // chạy lại được thì xoá trạng thái lỗi cũ
      await setStatus(inError ? { state: 'online', message: null, last_seen: new Date().toISOString() } : { last_seen: new Date().toISOString() })
      inError = false
      for (const id of await reg.refresh(ownUid)) await backfill(api, id, reg)
      lastBeat = now
    }
    if (now - lastMetrics >= 15 * 60_000) {
      const today = vnDay(now)
      await updateMetrics(today, ownUid)
      if (lastMetrics && vnDay(lastMetrics) !== today) await updateMetrics(addDays(today, -1), ownUid)
      lastMetrics = now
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
  setInterval(tick, 10_000)
}

process.on('SIGINT', async () => { await setStatus({ state: 'offline', message: 'Đã tắt chương trình' }).catch(() => {}); process.exit(0) })
process.on('SIGTERM', async () => { await setStatus({ state: 'offline', message: 'Đã tắt chương trình' }).catch(() => {}); process.exit(0) })
main().catch(async (e) => { await fail(e); process.exit(1) })
