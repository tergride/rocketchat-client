import { describe, expect, it } from 'vitest'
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
