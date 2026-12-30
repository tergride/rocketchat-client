import { expect, it } from 'vitest'
import { accountDefaults } from '../src/domain/settings'
import { canMarkRead, groupRooms } from '../src/domain/room-list'
import { decodeEvent } from '../src/rocket/realtime'
import { room } from './fixtures'

it('assigns each room only once and keeps the selected order local to a section', () => {
  const list = accountDefaults()
  const channel = room('a-10', { lastTime: 50 })
  const second = room('a-2')
  const direct = room('b', { type: 'd', threadUnread: ['m'] })
  const starred = room('c', { parentId: 'p', favorite: true })
  const locked = room('d', { encrypted: true, keyState: 'locked', alert: true })
  const source = [second, direct, starred, channel, locked]
  const groups = (query = '', unread = false) => groupRooms(source, list, 'ru', query, unread)
    .map(g => [g.id, ...g.rooms.map(r => r.id)])
  expect(groups()).toEqual([['star', 'c'], ['channels', 'a-10', 'a-2', 'd'], ['direct', 'b']])
  list.sectionOrder.channels = 'name'
  expect(groups('#a')).toEqual([['channels', 'a-2', 'a-10']])
  list.roomGrouping = 'activity'
  expect(groups('', true)).toEqual([['unread', 'b', 'd']])
  expect(canMarkRead(locked)).toBe(false)
  list.roomGrouping = 'all'
  expect(groups()).toEqual([['all', 'a-10', 'a-2', 'b', 'c', 'd']])
  expect(source[0]).toBe(second)
})

it('accepts only scoped subscription counters and distinguishes explicit zero from missing data', () => {
  const update = (row: unknown, user = 'alice') => decodeEvent({
    collection: 'stream-notify-user',
    fields: { eventName: user + '/subscriptions-changed', args: ['updated', row] },
  }, 'alice', 'open')
  const event = update({ rid: 'other', unread: 0, alert: false, f: true, tunread: ['m', 'm'], ls: { $date: 100 } })
  expect(event).toEqual({ kind: 'rooms', rid: 'other', subscription: {
    unread: 0, alert: false, favorite: true, threadUnread: ['m'], lastRead: 100,
  } })
  expect(update({ rid: 'other', alert: true, unread: -1 })).toEqual({ kind: 'rooms', rid: 'other', subscription: { alert: true } })
  expect(update({ rid: 'other', alert: true }, 'someone')).toBeUndefined()
})

it('accepts a scoped room timestamp without copying message content from a metadata event', () => {
  const hint = (lastMessage: unknown, owner = 'a') => decodeEvent({
    collection: 'stream-notify-user',
    fields: { eventName: owner + '/rooms-changed', args: ['updated', { _id: 'room', lm: { $date: 100 }, lastMessage }] },
  }, 'a', 'room')
  expect(hint({ rid: 'room', _id: 'id', msg: 'not a message stream' })).toEqual({
    kind: 'rooms', rid: 'room', latest: { id: 'id', time: 100 },
  })
  expect(hint(undefined)).toMatchObject({ latest: { id: '', time: 100 } })
  expect(hint({ _id: 'id', rid: 'another' })).not.toHaveProperty('latest')
  expect(hint({ _id: 'id' }, 'another')).toBeUndefined()
})

it('reconciles account data only on matching user notifications without trusting fields from the event', () => {
  const event = (diff: unknown, id = 'a', key = 'a/userData') => decodeEvent({
    collection: 'stream-notify-user', fields: { eventName: key, args: [{ id, type: 'updated', diff }] },
  }, 'a', undefined)
  expect(event({ 'settings.preferences.displayAvatars': false })).toEqual({ kind: 'account-changed' })
  expect(event({ roles: ['admin'] })).toEqual({ kind: 'account-changed' })
  expect(event({ status: 'away' })).toBeUndefined()
  expect(event({ roles: [] }, 'b')).toBeUndefined()
  expect(event({ roles: [] }, 'a', 'b/userData')).toBeUndefined()
})
