/**
 * Bản nháp số đang nhập dở, lưu trong máy.
 * Trên điện thoại, chuyển sang app khác (iPOS, báo cáo thu ngân…) thì trình duyệt có thể tắt trang để
 * tiết kiệm bộ nhớ; quay lại trang tải lại từ đầu. Lưu nháp để mở lại vẫn còn số đã gõ.
 */
const PREFIX = 'mem-draft:'
const KEEP_MS = 3 * 24 * 3600 * 1000 // nháp quá 3 ngày thì bỏ

type Stored<T> = { at: number; v: T }

export function readDraft<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    if (!raw) return null
    const s = JSON.parse(raw) as Stored<T>
    if (!s || typeof s.at !== 'number' || Date.now() - s.at > KEEP_MS) {
      localStorage.removeItem(PREFIX + key)
      return null
    }
    return s.v
  } catch {
    return null
  }
}

export function writeDraft<T>(key: string, v: T): void {
  try { localStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), v } satisfies Stored<T>)) } catch { /* máy đầy bộ nhớ: bỏ qua */ }
}

export function clearDraft(key: string): void {
  try { localStorage.removeItem(PREFIX + key) } catch { /* bỏ qua */ }
}

/** Dọn nháp cũ, gọi một lần khi mở app */
export function pruneDrafts(): void {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i)
      if (k?.startsWith(PREFIX)) readDraft(k.slice(PREFIX.length))
    }
  } catch { /* bỏ qua */ }
}
