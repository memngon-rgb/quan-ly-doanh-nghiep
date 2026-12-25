import { test } from 'node:test'
import assert from 'node:assert/strict'
import { maskPhones } from '../src/privacy.js'
import { dayMetrics } from '../src/metrics.js'
import { messageText, toRow } from '../src/message.js'
import { vnDay, vnDayRange, vnTime } from '../src/time.js'

test('che số điện thoại', () => {
  assert.equal(maskPhones('gọi 0901234567 nhé'), 'gọi 090****567 nhé')
  assert.equal(maskPhones('sđt 090 123 4567'), 'sđt 090****567')
  assert.equal(maskPhones('+84 901 234 567'), '090****567')
  assert.equal(maskPhones('84901234567'), '090****567')
  assert.equal(maskPhones('090.123.4567'), '090****567')
  assert.equal(maskPhones('đơn 40 phần, 350000đ'), 'đơn 40 phần, 350000đ')
  assert.equal(maskPhones('mã 2026122512'), 'mã 2026122512')
})

const at = (hm, staff) => ({ sent_at: `2026-12-25T${hm}:00Z`, staff })
test('đo thời gian trả lời', () => {
  const m = dayMetrics([at('01:00', false), at('01:05', false), at('01:20', true), at('02:00', false), at('02:10', true), at('02:11', true)])
  assert.equal(m.customer_msgs, 3); assert.equal(m.staff_msgs, 3)
  assert.equal(m.reply_avg_min, 15); assert.equal(m.reply_max_min, 20); assert.equal(m.unanswered, 0)
  const w = dayMetrics([at('01:00', true), at('03:00', false)])
  assert.equal(w.unanswered, 1); assert.equal(w.reply_avg_min, null); assert.equal(w.waiting_since, '2026-12-25T03:00:00.000Z')
  assert.deepEqual(dayMetrics([]).customer_msgs, 0)
})

test('đọc nội dung tin', () => {
  assert.equal(messageText({ msgType: 'webchat', content: 'chào' }), 'chào')
  assert.equal(messageText({ msgType: 'chat.photo', content: { title: '', description: '' } }), '[Ảnh]')
  assert.equal(messageText({ msgType: 'share.file', content: { title: 'baogia.pdf' } }), '[File] baogia.pdf')
  const r = toRow({ threadId: 'g1', isSelf: false, data: { msgId: 9, uidFrom: 'u1', ts: '1766646000000', msgType: 'webchat', content: 'sđt 0912345678', dName: 'A' } })
  assert.equal(r.text, 'sđt 091****678'); assert.equal(r.group_id, 'g1'); assert.equal(r.sent_at, '2025-12-25T07:00:00.000Z'); assert.equal(r.msg_id, '9')
})

test('ngày giờ Việt Nam', () => {
  assert.equal(vnDay('2026-12-24T17:30:00Z'), '2026-12-25')
  assert.equal(vnTime('2026-12-24T17:30:00Z'), '00:30')
  assert.deepEqual(vnDayRange('2026-12-25'), { from: '2026-12-24T17:00:00.000Z', to: '2026-12-25T17:00:00.000Z' })
})
