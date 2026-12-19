import { loadTable, saveTable } from '../../core/demo'
import { isDemo, sb } from '../../core/supabase'
import type { ColRow, ColSnapshot } from './logic'

// Bản xem thử không có số mẫu: số lương thật chỉ nằm ở Supabase (hoặc trong trình duyệt khi xem thử), không nằm trong mã nguồn.
const demo = () => loadTable<ColRow>('hr_col_snapshots', () => [])

export async function listCol(): Promise<ColRow[]> {
  if (isDemo) return [...demo()].sort((a, b) => b.month.localeCompare(a.month))
  const { data, error } = await sb().from('hr_col_snapshots').select('month, data, note, updated_at').order('month', { ascending: false })
  if (error) throw error
  return data as ColRow[]
}

export async function saveCol(data: ColSnapshot, note = ''): Promise<void> {
  const row: ColRow = { month: data.ky, data, note, updated_at: new Date().toISOString() }
  if (isDemo) {
    saveTable('hr_col_snapshots', [...demo().filter((r) => r.month !== row.month), row])
    return
  }
  const { error } = await sb().from('hr_col_snapshots').upsert({ month: row.month, data, note, updated_at: row.updated_at })
  if (error) throw error
}

export async function deleteCol(month: string): Promise<void> {
  if (isDemo) {
    saveTable('hr_col_snapshots', demo().filter((r) => r.month !== month))
    return
  }
  const { error } = await sb().from('hr_col_snapshots').delete().eq('month', month)
  if (error) throw error
}
