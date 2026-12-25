const need = (k) => {
  const v = process.env[k]
  if (!v) throw new Error(`Thiếu ${k} trong file .env (xem .env.example)`)
  return v
}

export const config = {
  supabaseUrl: need('SUPABASE_URL'),
  supabaseKey: need('SUPABASE_SERVICE_ROLE_KEY'),
  historyPages: Number(process.env.HISTORY_PAGES ?? 6),   // mỗi trang 50 tin
  historyDays: Number(process.env.HISTORY_DAYS ?? 7),
  sessionFile: process.env.ZALO_SESSION_FILE || 'session.json',
}
