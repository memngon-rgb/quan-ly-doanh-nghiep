// Edge Function admin-users: chỉ CHỦ được gọi. Tạo tài khoản đăng nhập và đặt lại PIN (mật khẩu 6 số).
// Việc gán vai trò, chi nhánh, quyền do web làm bằng quyền của Chủ (RLS), hàm này chỉ chạm vào phần đăng nhập.
// Khóa quản trị (SUPABASE_SERVICE_ROLE_KEY) do Supabase tự cấp cho hàm, KHÔNG để trong code hay web.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

/** PIN đúng 6 số, không phải dãy dễ đoán */
function pinError(pin: unknown): string | null {
  if (typeof pin !== 'string' || !/^\d{6}$/.test(pin)) return 'PIN phải đúng 6 chữ số.'
  if (/^(\d)\1{5}$/.test(pin)) return 'PIN quá dễ đoán (6 số giống nhau).'
  if ('0123456789012345'.includes(pin) || '9876543210987654'.includes(pin)) return 'PIN quá dễ đoán (dãy số liền nhau).'
  return null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const url = Deno.env.get('SUPABASE_URL')!
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
    const { data: who } = await admin.auth.getUser(token)
    if (!who?.user) return json({ error: 'Chưa đăng nhập.' }, 401)
    // Kiểm tra quyền bằng chính phiên đăng nhập của người gọi (RLS), không phụ thuộc quyền bảng của khóa quản trị
    const caller = createClient(url, req.headers.get('apikey') ?? Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    })
    const { data: isOwner, error: ownerErr } = await caller.rpc('is_owner')
    if (ownerErr) return json({ error: `Không kiểm tra được quyền: ${ownerErr.message}` }, 500)
    if (!isOwner) return json({ error: 'Chỉ Chủ mới được tạo tài khoản hoặc đặt lại PIN.' }, 403)

    const body = await req.json()
    const bad = pinError(body.pin)
    if (bad) return json({ error: bad }, 400)

    if (body.action === 'create') {
      const email = String(body.email ?? '').trim().toLowerCase()
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'Email chưa đúng.' }, 400)
      const { data, error } = await admin.auth.admin.createUser({
        email, password: body.pin, email_confirm: true,
        user_metadata: { full_name: String(body.full_name ?? '').trim(), created_by: who.user.id },
      })
      if (error) return json({ error: error.message }, 400)
      return json({ id: data.user.id })
    }
    if (body.action === 'reset_pin') {
      const id = String(body.user_id ?? '')
      const { data: t } = await caller.from('profiles').select('role').eq('id', id).single()
      if (!t) return json({ error: 'Không tìm thấy người dùng.' }, 404)
      if (t.role === 'owner' && id !== who.user.id) return json({ error: 'Không đặt lại PIN của Chủ khác.' }, 403)
      const { error } = await admin.auth.admin.updateUserById(id, { password: body.pin })
      if (error) return json({ error: error.message }, 400)
      return json({ ok: true })
    }
    return json({ error: 'Hành động không hợp lệ.' }, 400)
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'Lỗi không rõ.' }, 500)
  }
})
