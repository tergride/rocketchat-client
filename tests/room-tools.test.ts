import { describe, expect, it, vi } from 'vitest'
import { QuotePreviews } from '../src/app/messages/quote-previews'
import { RoomHistory } from '../src/app/rooms/history'
import { listSelection } from '../src/domain/formatting'
import { hasTranslation, translated } from '../src/domain/message-tools'
import { preview } from '../src/domain/history'
import { spans } from '../src/domain/markup'
import { quotedMessage } from '../src/domain/quotes'
import { combineBadges, pruneLimit, unreadBadge, validPrune, type RoomPrune } from '../src/domain/room-tools'
import { decodeMessage, decodeNotifications, decodeRooms, decodeServer } from '../src/rocket/decode'
import { decodeEvent } from '../src/rocket/realtime'
import { RoomMembersApi } from '../src/rocket/members'
import { RoomToolsApi } from '../src/rocket/room-tools'
import { message, room, server, user } from './fixtures'

describe('room actions', () => {
  it('displays the permitted parts of a member profile without requiring an email', async () => {
    const person = { id: 'alice', username: 'alice' }
    const row = { _id: person.id, username: person.username, name: 'Alice', bio: 'Planning', utcOffset: 3 }
    const get = vi.fn().mockResolvedValueOnce({ user: row })
      .mockResolvedValueOnce({ user: { ...row, emails: [{ address: 'alice@example.test' }] } })
      .mockResolvedValueOnce({ user: { ...row, _id: 'other' } })
    const api = new RoomMembersApi({ get, post: vi.fn() }, 'https://chat.example.test')
    expect(await api.details(person)).toMatchObject({ ...person, bio: 'Planning', email: undefined, utcOffset: 3 })
    expect(await api.details(person)).toMatchObject({ email: 'alice@example.test' })
    await expect(api.details(person)).rejects.toMatchObject({ reason: 'invalid' })
  })

  const request: RoomPrune = {
    oldest: 1000, latest: 2000, users: ['alice'], inclusive: false, excludePinned: true,
    ignoreDiscussion: true, ignoreThreads: true, filesOnly: false,
  }

  it('rejects unsafe pruning filters locally and verifies a server confirmation for exactly this room', async () => {
    const post = vi.fn().mockResolvedValue({ success: true, _id: 'other', count: 1 })
    const api = new RoomToolsApi({ get: vi.fn(), post })
    for (const change of [{ oldest: 2000 }, { oldest: -1 }, { latest: NaN }, { users: [''] }, { users: ['a, b'] }]) {
      expect(validPrune({ ...request, ...change })).toBe(false)
      await expect(api.prune('r', { ...request, ...change })).rejects.toMatchObject({ reason: 'invalid' })
    }
    expect(post).not.toHaveBeenCalled()
    await expect(api.prune('r', request)).rejects.toMatchObject({ reason: 'invalid' })
    expect(post).toHaveBeenCalledWith('rooms.cleanHistory', {
      ...request, oldest: new Date(1000).toISOString(), latest: new Date(2000).toISOString(),
      limit: pruneLimit, roomId: 'r', ignoreDiscussionOrigin: true,
    })
    expect(post).toHaveBeenCalledTimes(1)
    post.mockResolvedValueOnce({ success: true, _id: 'r', count: 0 })
    await expect(api.prune('r', { ...request, filesOnly: true })).resolves.toBe(0)
  })

  it('applies bulk deletion only in the subscribed room and distinguishes file removals', () => {
    const frame = (rid: string) => ({
      collection: 'stream-notify-room', fields: { eventName: 'r/deleteMessageBulk',
        args: [{ rid, ids: ['m', '', null, 'm', 'x'], filesOnly: true }] },
    })
    expect(decodeEvent(frame('other'), 'u', 'r')).toBeUndefined()
    expect(decodeEvent(frame('r'), 'u', 'elsewhere')).toBeUndefined()
    expect(decodeEvent(frame('r'), 'u', 'r')).toEqual({ kind: 'rooms', rid: 'r', bulk: { ids: ['m', 'x'], filesOnly: true } })
  })

  it('inherits account rules until a subscription explicitly overrides them', () => {
    expect(decodeNotifications({
      desktopNotifications: 'mentions', desktopPrefOrigin: 'subscription',
      mobilePushNotifications: 'nothing', mobilePrefOrigin: 'user',
      emailNotifications: 'bad', emailPrefOrigin: 'subscription', muteGroupMentions: true,
      hideUnreadStatus: true, hideMentionStatus: false, audioNotificationValue: 'none',
    })).toEqual({ enabled: true, muteGroup: true, unread: false, unreadAlert: 'default', mentions: true,
      desktop: 'mentions', mobile: 'default', email: 'default', sound: 'none' })
  })

  it('forgets revoked rooms and drops the forward path when visiting a new chat', () => {
    const history = new RoomHistory()
    history.visit('one', 'two')
    history.visit('two', 'three')
    history.forget('two')
    expect(history.step('back', 'three')).toBe('one')
    expect(history.step('forward', 'one')).toBe('three')
    history.step('back', 'three')
    history.visit('one', 'four')
    expect(history.step('forward', 'four')).toBeUndefined()
    expect(history.step('back', 'four')).toBe('one')
    expect(history.step('back', 'one')).toBeUndefined()
  })
})

describe('mixed history and message rendering', () => {
  const raw = { _id: 'a', t: 'd', usernames: [user.username, 'bob'], encrypted: true }
  const subscription = { rid: 'a', t: 'd', encrypted: true }
  const policy = (value: unknown) => decodeServer(server.url, { version: server.version }, [{ _id: 'E2E_Enable', value }]).encryption

  it('requires an explicit workspace override and treats ciphertext independently of the current room flag', () => {
    for (const value of [true, null, 'false', undefined]) {
      expect(decodeRooms([raw], [subscription], user, policy(value))[0]?.encrypted).toBe(true)
    }
    const lastMessage = { t: 'e2e', msg: 'not plaintext' }
    expect(decodeRooms([{ ...raw, lastMessage }], [subscription], user, policy(false))[0]).toMatchObject({
      encrypted: false, encryptionDisabled: true, lastText: { key: 'common.encrypted' },
    })
    expect(decodeRooms([{ ...raw, encrypted: false }], [subscription], user, policy(true))[0]?.encrypted).toBe(false)
    expect(decodeRooms([{ ...raw, encrypted: undefined }], [subscription], user, policy(true))[0]?.encrypted).toBe(true)
  })

  it('pairs Rocket.Chat quote markers with snapshots without following external links or exposing locked content', () => {
    const href = server.url + '/channel/general?msg=original'
    const marker = '[ ](' + href + ')'
    const record = {
      _id: 'reply', rid: 'general', u: { _id: 'u', username: 'name' }, ts: 1000, msg: marker + '\nReply',
      attachments: [{ message_link: href, author_name: 'name', text: 'Snapshot' }],
    }
    const reply = decodeMessage(record, user.id)
    expect(preview(reply)).toBe('Reply')
    expect(quotedMessage(reply, server.url, [room()])).toMatchObject({
      text: 'Reply', quotes: [{ id: 'original', rid: 'general', text: 'Snapshot', author: 'name' }],
    })
    expect(quotedMessage(reply, 'https://other.example.org', [room()]).quotes[0]?.rid).toBeUndefined()
    expect(decodeMessage({ ...record, t: 'e2e' }, user.id)).toMatchObject({ text: '', quotes: undefined })
    expect(quotedMessage(message('original', { text: marker }), server.url, [room()]).quotes).toHaveLength(0)
  })

  it('applies list markers to whole selected lines, skipping a trailing unselected line and preserving code', () => {
    const input = 'Intro\none\ntwo\nEnd'
    const list = listSelection(input, 7, input.indexOf('End'), true)
    expect(list).toEqual({ from: 6, to: 13, content: '1. one\n2. two' })
    expect(listSelection(list.content, 0, list.content.length, true).content).toBe('one\ntwo')
    const parts = spans('- first\n- second\n```\n- code\n```', 'quote')
    expect(parts.filter(part => part.type === 'marker')).toHaveLength(2)
    expect(parts.at(-1)).toMatchObject({ type: 'pre', value: '- code\n' })
  })
})

it('batches missing original messages without following old addresses or showing messages from another room', async () => {
  vi.useFakeTimers()
  try {
    let finish!: (messages: ReturnType<typeof message>[]) => void
    const fetch = vi.fn(async () => new Promise<ReturnType<typeof message>[]>(resolve => { finish = resolve }))
    const quotes = new QuotePreviews({ quoteSources: fetch }, () => 'general')
    const old = quotedMessage(message('answer', { text: '[ ](http://previous.invalid/channel/general?msg=before)\nReply' }), server.url, [room()])
    expect(old.quotes[0]).toMatchObject({ local: true, rid: undefined, id: 'before' })
    quotes.request('other', 'before')
    for (const id of ['before', 'before', 'after', 'removed']) quotes.request('general', id)
    await vi.advanceTimersByTimeAsync(310)
    expect(fetch).toHaveBeenCalledExactlyOnceWith('general', ['before', 'after', 'removed'])
    quotes.forget('general', ['removed'])
    finish([message('before'), message('after', { rid: 'other' }), message('removed'), message('extra')])
    await vi.advanceTimersByTimeAsync(1)
    expect(quotes.get('general', 'before')?.id).toBe('before')
    expect(quotes.get('general', 'after')).toBeNull()
    expect(quotes.get('general', 'removed')).toBeUndefined()
    expect(quotes.get('general', 'extra')).toBeUndefined()
    quotes.request('general', 'another')
    quotes.clear()
    await vi.advanceTimersByTimeAsync(15000)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(quotes.get('general', 'before')).toBeUndefined()
  } finally { vi.useRealTimers() }
})

it('decodes read receipts for the watched room and rejects malformed thread or date payloads', () => {
  const event = (payload: unknown, key = 'general/messagesRead') => decodeEvent({
    collection: 'stream-notify-room', fields: { eventName: key, args: [payload] },
  }, 'me', 'general')
  const good = { until: { $date: 1000 }, tmid: 'thread' }
  expect(event(good)).toEqual({ kind: 'messages-read', rid: 'general', thread: 'thread', until: 1000 })
  expect(event(good, 'other/messagesRead')).toBeUndefined()
  expect(event(good, 'general/messagesRead/other')).toBeUndefined()
  for (const bad of [{ until: -1 }, { until: {} }, { ...good, tmid: 12 }, { ...good, rid: 'other' }]) {
    expect(event(bad)).toBeUndefined()
  }
})

it('matches language tags on messages, quotes, files and cards without changing the source', () => {
  const data = {
    _id: 'one', rid: 'room', u: { _id: 'user' }, msg: 'Original', ts: 1000,
    translations: { constructor: 'not a locale', 'es-MX': 'Mensaje', ru: 1 },
    attachments: [
      { fileId: 'file', title: 'readme.txt', description: 'Caption', translations: { ru: 'Подпись' } },
      { message_link: 'quote', text: 'Quote', translations: { ru: 'Цитата' } },
      { title: 'Result', text: 'Details', translations: { ru: 'Сведения' } },
    ],
  }
  const msg = decodeMessage(data, 'viewer')
  expect(msg.text).toBe('Original')
  expect(translated(msg, 'es-MX')).toBe('Mensaje')
  expect(translated(msg, 'constructor')).toBeUndefined()
  expect(translated(msg, 'ru')).toBeUndefined()
  expect(hasTranslation(msg, 'ru')).toBe(true)
  expect(translated(msg.attachments[0]!, 'ru-RU')).toBe('Подпись')
  expect(translated(msg.quotes![0]!, 'ru')).toBe('Цитата')
  expect(translated(msg.cards![0]!, 'ru')).toBe('Сведения')
  expect(hasTranslation(decodeMessage({ ...data, t: 'e2e' }, 'viewer'), 'ru')).toBe(false)
})

it('uses a single activity dot only when there are no numeric badges, respecting server and room preferences', () => {
  const muted = room('a', { unread: 10, muted: true })
  const dot = room('b', { alert: true })
  const explicit = room('c', { alert: true, notifications: decodeNotifications({ unreadAlert: 'all' }) })
  const hidden = room('d', { alert: true, notifications: decodeNotifications({ unreadAlert: 'nothing' }) })
  expect(unreadBadge([dot, muted], false)).toBe(0)
  expect(unreadBadge([dot, muted], true)).toBe('•')
  expect(unreadBadge([explicit], false)).toBe('•')
  expect(unreadBadge([hidden], true)).toBe(0)
  expect(unreadBadge([dot, explicit, { ...hidden, unread: 2 }], true)).toBe(2)
  expect(combineBadges('•', 2)).toBe(2)
  expect(combineBadges(0, '•')).toBe('•')
  expect(combineBadges(4, 3)).toBe(7)
})
