import { maskPhones } from './privacy.js'

/** Lấy chữ đọc được từ một tin Zalo (chữ, ảnh, file, link, sticker...). */
export function messageText(data) {
  const c = data.content
  const type = String(data.msgType || '')
  if (typeof c === 'string') return c
  if (c && typeof c === 'object') {
    const title = typeof c.title === 'string' ? c.title : ''
    const desc = typeof c.description === 'string' ? c.description : ''
    const label = type.includes('photo') ? 'Ảnh' : type.includes('sticker') ? 'Sticker' : type.includes('voice') ? 'Ghi âm'
      : type.includes('video') ? 'Video' : type.includes('file') ? 'File' : type.includes('link') ? 'Link' : type.includes('location') ? 'Vị trí' : 'Tệp'
    return `[${label}]${title ? ' ' + title : ''}${desc && desc !== title ? ' — ' + desc : ''}`
  }
  return `[${type || 'tin'}]`
}

/** Đổi tin nhóm của zca-js thành dòng ghi vào cs_zalo_messages. */
export function toRow(msg) {
  const d = msg.data
  const text = maskPhones(messageText(d)).slice(0, 4000)
  return {
    msg_id: String(d.msgId),
    group_id: String(msg.threadId),
    sender_uid: String(d.uidFrom),
    is_self: !!msg.isSelf,
    sent_at: new Date(Number(d.ts)).toISOString(),
    msg_type: String(d.msgType || ''),
    text,
    quote_text: d.quote?.msg ? maskPhones(String(d.quote.msg)).slice(0, 500) : null,
    _name: d.dName || '',
  }
}
