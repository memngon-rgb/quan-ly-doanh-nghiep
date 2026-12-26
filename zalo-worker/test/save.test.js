import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validate } from '../tools/cs-save.mjs'

test('kiểm file tổng hợp', () => {
  const ok = validate({ day: '2026-12-25', results: [{ group_id: 'g1', mood: 'chua_on', summary: ' Giao trễ ', issues: [{ title: 'Trễ', severity: 'xx' }, { title: '' }], done: ['a', ''], new_tasks: [{ title: 'Gửi VAT', owner: '' }], closed_task_ids: [1] }] })
  assert.deepEqual(ok.errs, [])
  const r = ok.results[0]
  assert.equal(r.summary, 'Giao trễ'); assert.deepEqual(r.issues, [{ title: 'Trễ', severity: 'vua', unhappy: false, owner: null, reply: null }])
  assert.deepEqual(r.done, ['a']); assert.deepEqual(r.new_tasks, [{ title: 'Gửi VAT', owner: null }]); assert.deepEqual(r.closed_task_ids, ['1'])
  assert.equal(validate({ day: '25/12', results: [{ mood: 'vui' }] }).errs.length, 3)
})
