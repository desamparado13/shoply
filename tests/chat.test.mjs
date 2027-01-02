import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mergeMessages, mergePage, nicknames } from '../src/lib/chat.ts'

const empty = { messages: [], hasOlder: false }
const row = (id) => ({ id, nickname: nicknames[id % 3], body: 'Message ' + id })
const page = (last) => Array.from({ length: Math.min(last, 51) }, (_, index) => row(last - index))

test('all three names share one ordered conversation, without duplicate send echoes', () => {
  assert.deepEqual(nicknames, ['Zoshua', 'Top', 'Person 3'])
  assert.deepEqual(mergeMessages([row(1), row(3)], [row(2), row(3)]), [row(1), row(2), row(3)])
})

test('the latest 50 load first and new messages cannot move the older page boundary', () => {
  const first = mergePage(empty, page(106))
  assert.equal(first.messages.length, 50)
  assert.equal(first.messages[0].id, 57)
  assert.equal(first.hasOlder, true)
  const second = mergePage(mergePage(first, page(107)), page(56), 57)
  assert.equal(second.messages.length, 101)
  const full = mergePage(second, page(6), 7)
  assert.equal(full.hasOlder, false)
  assert.deepEqual(full.messages, Array.from({ length: 107 }, (_, index) => row(index + 1)))
  assert.deepEqual(mergePage(full, page(107)), full)
})

test('a pending history response cannot discard a new live message', () => {
  const live = { messages: [row(110)], hasOlder: false }
  const loaded = mergePage(live, page(109))
  assert.equal(loaded.messages.at(-1).id, 110)
  assert.equal(loaded.messages.length, 51)
  assert.equal(loaded.hasOlder, true)
})

test('after a long disconnection, paging back fills the gap and ignores stale responses', () => {
  const before = mergePage(empty, page(57))
  const after = mergePage(before, page(150))
  assert.equal(after.messages[0].id, 101)
  assert.equal(after.hasOlder, true)
  assert.equal(mergePage(after, page(7), 8), after)
  const older = mergePage(after, page(100), 101)
  assert.deepEqual(older.messages.map((m) => m.id), Array.from({ length: 100 }, (_, i) => 51 + i))
})
