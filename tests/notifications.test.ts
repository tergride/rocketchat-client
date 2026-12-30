import { describe, expect, it } from 'vitest'
import { decodeEvent } from '../src/rocket/realtime'
import { noticeRead } from '../src/domain/notices'
import { room } from './fixtures'
import { clearNotifications, reserveNotice } from '../src/app/sessions/notifications'
import { accountDefaults, notificationText, type AccountSettings } from '../src/domain/settings'

describe('notification privacy and routing', () => {
  const format = (settings: Partial<AccountSettings>, locked: boolean) =>
    notificationText({ ...accountDefaults(), ...settings }, 'Канал', 'Алиса', 'Закрытый текст', locked, 'Новое сообщение')

  it('uses the stricter mode while locked without changing the normal preference', () => {
    const full = { title: 'Алиса · Канал', body: 'Закрытый текст' }
    const sender = { ...full, body: 'Новое сообщение' }
    const privateText = { ...sender, title: 'Rocket.Chat Client' }
    expect(format({}, true)).toEqual(full)
    expect(format({ locked: 'sender' }, true)).toEqual(sender)
    expect(format({ mode: 'sender', locked: 'same' }, true)).toEqual(sender)
    expect(format({ mode: 'private', locked: 'sender' }, true)).toEqual(privateText)
    expect(format({ mode: 'sender', locked: 'private' }, true)).toEqual(privateText)
    expect(format({ locked: 'hidden' }, true)).toBeNull()
    expect(format({ locked: 'hidden' }, false)).toEqual(full)
    expect(notificationText(accountDefaults(), '', '', '', false, 'Новое сообщение')).toEqual(privateText)
  })

  it('only closes delivered notices for the read conversation', () => {
    const current = room('a', { lastRead: 10, unread: 2, alert: true, threadUnread: ['unread'] })
    const plain = { notice: 3, rid: 'a', id: 'm', observed: false, lastRead: 10 }
    const reply = { ...plain, notice: 4, thread: 'unread', observed: true }
    expect(noticeRead(plain, current)).toBe(false)
    expect(noticeRead(plain, current, { kind: 'thread', thread: 'unread' })).toBe(false)
    expect(noticeRead(plain, current, { kind: 'room' })).toBe(true)
    expect(noticeRead(plain, room('b'), { kind: 'all' })).toBe(false)
    current.lastRead = 25
    expect(noticeRead(plain, current)).toBe(true)
    expect(noticeRead(reply, current)).toBe(false)
    expect(noticeRead(reply, current, { kind: 'room' })).toBe(false)
    expect(noticeRead(reply, current, { kind: 'all' })).toBe(true)
    current.threadUnread = []
    current.lastRead = 10
    expect(noticeRead(reply, current)).toBe(true)
    expect(noticeRead({ ...reply, observed: false }, current)).toBe(false)
  })

  it('plays the new-room sound only for an unseen inserted subscription with an alert', () => {
    const event = (action: string, values: Record<string, unknown> = {}) => decodeEvent({
      collection: 'stream-notify-user', fields: { eventName: 'u/subscriptions-changed', args: [action, { rid: 'r', alert: true, ...values }] },
    }, 'u', undefined)
    expect(event('inserted')).toMatchObject({ kind: 'rooms', rid: 'r', newRoom: true })
    expect(event('updated')).not.toHaveProperty('newRoom')
    expect(event('inserted', { ls: 42 })).not.toHaveProperty('newRoom')
    expect(event('inserted', { alert: false })).not.toHaveProperty('newRoom')
  })

  it('coalesces repeated events within one account and room, even after a tap', async () => {
    expect(reserveNotice('a', 'r', 'm', 10)).toBe(true)
    expect(reserveNotice('a', 'r', 'm', 20)).toBe(false)
    expect(reserveNotice('b', 'r', 'm', 30)).toBe(true)
    expect(reserveNotice('a', 'r2', 'm', 40)).toBe(true)
    await clearNotifications('a')
    expect(reserveNotice('a', 'r', 'm', 50)).toBe(true)
    expect(reserveNotice('b', 'r', 'm', 60)).toBe(false)
    expect(reserveNotice('b', 'r', 'm', 60 + 15 * 60_000)).toBe(true)
  })
})
