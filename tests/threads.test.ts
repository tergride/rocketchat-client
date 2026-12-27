import { expect, test } from 'vitest'
import { countReplies, markThreadRead, syncThreadCounts, threadCount, threadLabel } from '../src/domain/threads'
import { message, room } from './fixtures'

test('keeps the previous clean snapshot per thread even when the main room is read', () => {
  const clean = room()
  syncThreadCounts(clean, undefined, 900)
  const first = room('general', { threadUnread: ['a', 'b'], threadMentions: ['b'] })
  syncThreadCounts(first, clean, 1100)
  markThreadRead(first, 'a', 1170)
  const next = room('general', { threadUnread: ['a', 'b'], lastRead: 1200 })
  syncThreadCounts(next, first, 1300)
  expect(threadCount(next, 'b')?.since).toBe(900)
  expect(threadCount(next, 'a')?.since).toBe(1170)
  expect(first.threadMentions).toEqual(['b'])
  const cleared = room()
  syncThreadCounts(cleared, next, 1400)
  expect(cleared.threadCounts).toEqual([])
})

test('counts distinct incoming replies, excluding edits, own replies, tombstones and foreign rooms', () => {
  const badge = { id: 'a', value: 1, partial: true, since: 850 }
  const reply = message('reply', { thread: 'a' })
  const messages = [reply, { ...reply, updated: 1700 }, message('second', { thread: 'a', mirror: true }),
    message('deleted', { thread: 'a', system: 'удалил сообщение' }),
    message('mine', { thread: 'a', author: { id: 'me', name: 'Me', username: 'me' } }),
    message('other', { thread: 'b' }), message('foreign', { thread: 'a', rid: 'foreign' })]
  expect(countReplies(badge, 'me', 'general', { messages, more: true })).toEqual({ value: 2, partial: true })
  messages.push(message('old', { thread: 'a', time: 850, updated: 3000 }))
  expect(countReplies(badge, 'me', 'general', { messages, more: true })).toEqual({ value: 2, partial: false })
  expect(countReplies({ ...badge, since: undefined }, 'me', 'general', { messages, more: false }))
    .toEqual({ value: 1, partial: true })
  expect(threadLabel(badge, message('a', { replies: 1 }))).toBe('1')
  expect(threadLabel(badge, message('a', { replies: 17 }))).toBe('1+')
})
