import { createClient } from '@supabase/supabase-js'
import { config } from './config.js'

export const db = createClient(config.supabaseUrl, config.supabaseKey, { auth: { persistSession: false } })

/** Ném lỗi kèm tên việc để log dễ đọc */
export async function must(label, p) {
  const { data, error } = await p
  if (error) throw new Error(`${label}: ${error.message}`)
  return data
}

export async function setStatus(patch) {
  await must('cập nhật trạng thái', db.from('cs_zalo_status').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', 1))
}
