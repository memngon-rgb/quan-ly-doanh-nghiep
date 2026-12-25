/**
 * Gọi Supabase REST bằng fetch có sẵn của Node (không cần npm install).
 * Trong phiên Claude Code trên cloud: khoá được proxy tự gắn, chạy với NODE_USE_ENV_PROXY=1.
 * Trên máy khác: đặt SUPABASE_URL và SUPABASE_SERVICE_ROLE_KEY.
 */
export const URL_ = (process.env.SUPABASE_URL || 'https://cvzbpqhncnygmdndliks.supabase.co').replace(/\/$/, '') + '/rest/v1/'
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'proxy-injected'
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }

export async function rest(path, { method = 'GET', body, prefer } = {}) {
  const r = await fetch(URL_ + path, { method, headers: { ...H, ...(prefer ? { Prefer: prefer } : {}) }, body: body == null ? undefined : JSON.stringify(body) })
  const t = await r.text()
  if (!r.ok) {
    const e = new Error(`${method} ${path.split('?')[0]}: ${r.status} ${t.slice(0, 300)}`)
    e.code = (() => { try { return JSON.parse(t).code } catch { return '' } })()
    throw e
  }
  return t ? JSON.parse(t) : null
}

/** Đọc hết (PostgREST trả tối đa 1000 dòng một lần). order phải là khoá duy nhất. */
export async function all(path, order) {
  const out = []
  for (let off = 0; ; off += 1000) {
    const rows = await rest(`${path}${path.includes('?') ? '&' : '?'}order=${order}&limit=1000&offset=${off}`)
    out.push(...rows)
    if (rows.length < 1000) return out
  }
}

export const enc = encodeURIComponent
