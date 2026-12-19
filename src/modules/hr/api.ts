import { loadTable, saveTable } from '../../core/demo'
import { isDemo, sb } from '../../core/supabase'
import type { ColRow, ColSnapshot } from './logic'

// Không có số mẫu: số lương thật chỉ nằm ở Supabase hoặc trong trình duyệt, không nằm trong mã nguồn (repo công khai).
// Khi Supabase chưa chạy migration 0048 (chưa có bảng hr_col_snapshots), web tạm lưu trong trình duyệt này để vẫn xem được.
const local = () => loadTable<ColRow>('hr_col_snapshots', () => [])
const noTable = (e: unknown) => /hr_col_snapshots|does not exist|schema cache|PGRST20[0-9]|42P01/i.test(String((e as { message?: string; code?: string })?.message ?? '') + String((e as { code?: string })?.code ?? ''))

/** true khi đang dùng bản lưu tạm trong trình duyệt (chưa có bảng Supabase) */
export let colLocalOnly = isDemo

export async function listCol(): Promise<ColRow[]> {
  const sorted = (rows: ColRow[]) => [...rows].sort((a, b) => b.month.localeCompare(a.month))
  if (isDemo) return sorted(local())
  const { data, error } = await sb().from('hr_col_snapshots').select('month, data, note, updated_at').order('month', { ascending: false })
  if (error) {
    if (noTable(error)) { colLocalOnly = true; return sorted(local()) }
    throw error
  }
  colLocalOnly = false
  return data as ColRow[]
}

export async function saveCol(data: ColSnapshot, note = ''): Promise<void> {
  const row: ColRow = { month: data.ky, data, note, updated_at: new Date().toISOString() }
  if (!colLocalOnly) {
    const { error } = await sb().from('hr_col_snapshots').upsert({ month: row.month, data, note, updated_at: row.updated_at })
    if (!error) return
    if (!noTable(error)) throw error
    colLocalOnly = true
  }
  saveTable('hr_col_snapshots', [...local().filter((r) => r.month !== row.month), row])
}

export async function deleteCol(month: string): Promise<void> {
  if (!colLocalOnly) {
    const { error } = await sb().from('hr_col_snapshots').delete().eq('month', month)
    if (!error) return
    if (!noTable(error)) throw error
  }
  saveTable('hr_col_snapshots', local().filter((r) => r.month !== month))
}
