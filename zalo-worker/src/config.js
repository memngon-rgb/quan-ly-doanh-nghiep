const need = (k) => {
  const v = process.env[k]
  if (!v) throw new Error(`Thiếu ${k} trong file .env (xem .env.example)`)
  return v
}

export const config = {
  supabaseUrl: need('SUPABASE_URL'),
  supabaseKey: need('SUPABASE_SERVICE_ROLE_KEY'),
  anthropicKey: process.env.ANTHROPIC_API_KEY || '',
  model: process.env.ZALO_AI_MODEL || 'claude-haiku-5-5',
  summaryHour: Number(process.env.SUMMARY_HOUR ?? 21),
  historyCount: Math.min(50, Number(process.env.HISTORY_COUNT ?? 50)),
  sessionFile: process.env.ZALO_SESSION_FILE || 'session.json',
}
