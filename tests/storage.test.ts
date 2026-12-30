import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { afterEach, describe, expect, it } from 'vitest'
import { draftKey } from '../src/domain/history'
import { defaults, MB } from '../src/domain/settings'
import { AccountStorage, DeviceStorage } from '../src/storage/database'
import { accountKey, Credentials, seal, unseal } from '../src/storage/secure'
import { message, post, room } from './fixtures'

const devices: DeviceStorage[] = []
async function setup() {
  const name = crypto.randomUUID()
  const db = new DeviceStorage(name)
  devices.push(db)
  const a = await accountKey('https://chat.example/org/', 'alice')
  const b = await accountKey('https://chat.example/org', 'bob')
  const key = await new Credentials(a).encryptionKey(true)
  const alice = new AccountStorage(db, a, key)
  const bob = new AccountStorage(db, b, await new Credentials(b).encryptionKey(true))
  return { db, alice, bob, key, name }
}
afterEach(async () => { await Promise.all(devices.splice(0).map(db => db.close())) })

describe('account records', () => {
  it('restores per-room sync checkpoints for only the active account after a restart', async () => {
    const { db, alice, bob, key } = await setup()
    const first = { rid: 'general', viewed: 100, since: 500, more: true, oldest: 50, oldestOffset: 3,
      positions: [{ mid: 'm', top: -25 }, { mid: 'reply', thread: 'm', top: -5 }] }
    const second = { rid: 'private', viewed: 200, since: 900, more: false }
    await alice.saveChanges(first, [])
    await alice.saveChanges(second, [])
    await bob.saveChanges({ ...first, since: 1 }, [])
    await db.close()
    const restored = new AccountStorage(db, alice.account, key)
    const checkpoints = await restored.syncData()
    expect(checkpoints).toHaveLength(2)
    expect(checkpoints).toEqual(expect.arrayContaining([first, second]))
    await restored.forgetRoom(first.rid)
    expect(await restored.syncData()).toEqual([second])
    expect(await bob.syncData()).toEqual([{ ...first, since: 1 }])
  })

  it('keeps only opaque, account-scoped notice targets across restarts', async () => {
    const { db, alice, bob, key } = await setup()
    const targets = [{ notice: 42, rid: 'secret-room', id: 'secret-post', lastRead: 45, observed: false }]
    await alice.saveDeliveredNotices(targets)
    const restored = new AccountStorage(db, alice.account, key)
    await expect(restored.deliveredNotices()).resolves.toEqual(targets)
    await expect(bob.deliveredNotices()).resolves.toBeUndefined()
    expect(JSON.stringify(await db.entries())).not.toContain('secret-room')
    await restored.saveDeliveredNotices([])
    await expect(alice.deliveredNotices()).resolves.toBeUndefined()
  })

  it('only restores an Android notification in the original account with the matching notice id', async () => {
    const { db, alice, bob, key } = await setup()
    const ticket = await alice.noticeTicket(73, 'private-room', 'reply-id')
    expect(ticket).not.toMatch(/private-room|reply-id/)
    const restored = new AccountStorage(db, alice.account, key)
    await expect(restored.noticeDestination(73, ticket)).resolves.toEqual({ key: alice.account, rid: 'private-room', id: 'reply-id' })
    await expect(restored.noticeDestination(74, ticket)).resolves.toBeUndefined()
    await expect(bob.noticeDestination(73, ticket.replace(alice.account, bob.account))).resolves.toBeUndefined()
    await expect(restored.noticeDestination(73, ticket.slice(0, -8))).resolves.toBeUndefined()
    await expect(restored.noticeDestination(73, ticket + '.extra')).resolves.toBeUndefined()
  })

  it('never persists decrypted messages or temporary key state with the room list', async () => {
    const { alice } = await setup()
    const sync = { rid: 'general', viewed: Date.now(), since: 500, more: false }
    await alice.saveChanges(sync, [message('secure', { encrypted: true, unlocked: true })])
    expect((await alice.messagePage('general')).messages).toEqual([])
    await alice.saveRooms([room('general', { encrypted: true, keyState: 'ready' })])
    expect((await alice.rooms())?.[0]?.keyState).toBeUndefined()
  })

  it('does not trust another account, record ID or damaged ciphertext', async () => {
    const { key } = await setup()
    const value = { text: 'Синтетическое содержимое' }
    const item = await seal(key, 'a', value)
    expect(await unseal(key, 'a', item)).toEqual(value)
    await expect(unseal(key, 'b', item)).rejects.toMatchObject({ reason: 'storage' })
    new Uint8Array(item.data)[0] = (new Uint8Array(item.data)[0] ?? 0) ^ 1
    await expect(unseal(key, 'a', item)).rejects.toMatchObject({ reason: 'storage' })
    expect(await accountKey('example.org', '1')).not.toBe(await accountKey('example.org/prefix', '1'))
  })

  it('keeps unsent copies and drafts through a cache purge and restart', async () => {
    const { db, alice, bob, key, name } = await setup()
    const sync = { rid: 'general', viewed: Date.now(), since: 500, more: false }
    await alice.saveChanges(sync, [message()])
    await bob.saveChanges(sync, [message()])
    await alice.saveDraft(draftKey('general', 'thread'), { text: 'черновик' })
    const content = new Blob(['вложение'])
    await alice.enqueue([{ item: post(), data: content }], 1)
    await alice.saveMedia('general', '/file-upload/image/a', 'image', content)
    await db.clear('history', alice.account)
    await db.clear('image')
    expect((await bob.messagePage('general')).messages).toHaveLength(1)
    expect((await alice.messagePage('general')).messages).toHaveLength(0)
    await db.close()
    const restarted = new DeviceStorage(name)
    devices.push(restarted)
    const account = new AccountStorage(restarted, alice.account, key)
    expect((await account.posts())[0]?.text).toBe(post().text)
    expect((await account.drafts())[0]?.draft.text).toBe('черновик')
    expect(await (await account.copy('p1'))?.text()).toBe('вложение')
    expect(await account.media('general', '/file-upload/image/a', false)).toBeUndefined()
    await account.removePost('p1')
    expect(await account.copy('p1')).toBeUndefined()
  })

  it('checks total copy limits across accounts and rolls back an entire batch', async () => {
    const { db, alice, bob } = await setup()
    const blob = new Blob([new Uint8Array(MB / 2)])
    await alice.enqueue([{ item: post(), data: blob }], 1)
    await bob.saveDraft('x', { text: 'Оставить' })
    await expect(bob.enqueue([{ item: post('1'), data: blob }, { item: post('2'), data: blob }], 1, 'x')).rejects.toMatchObject({ reason: 'storage' })
    expect(await bob.posts()).toEqual([])
    expect(await bob.drafts()).toHaveLength(1)
    expect((await db.usage()).find(u => u.account === alice.account)?.outbox).toBe(blob.size)
  })

  it('ages history by user view, preserving the original timestamp through background edits', async () => {
    const { db, alice, bob } = await setup()
    const old = { rid: 'general', viewed: 100, since: 1, more: true }
    await alice.saveChanges(old, [message()])
    await alice.saveChanges(old, [message('hello', { text: 'Изменено позже', updated: Date.now() })])
    await bob.saveChanges({ ...old, viewed: Date.now() }, [message()])
    await db.trim({ ...defaults(), historyDays: 1 })
    expect((await alice.messagePage('general')).messages).toHaveLength(0)
    expect((await bob.messagePage('general')).messages).toHaveLength(1)
  })
})

it('pages equal timestamps without gaps, keeps edits and updates room age without touching every message', async () => {
  const { db, alice, bob } = await setup()
  const sync = { rid: 'general', viewed: 100, since: 500, more: false }
  const items = Array.from({ length: 331 }, (_, i) => message(String(i), { time: 100 + Math.floor(i / 200) }))
  await alice.saveChanges(sync, items)
  await bob.saveChanges(sync, [message('foreign')])
  const first = await alice.messagePage(sync.rid)
  expect(first.messages).toHaveLength(160)
  expect(first.next).toBeDefined()
  const rest: string[] = []
  for await (const page of alice.messagePages(sync.rid, first.next)) {
    rest.push(...page.messages.map(m => m.id))
  }
  expect(rest.length).toBe(171)
  expect(new Set([...first.messages.map(m => m.id), ...rest])).toEqual(new Set(items.map(m => m.id)))
  await alice.saveChanges({ ...sync, viewed: Date.now() }, [], ['0'])
  await db.trim({ ...defaults(), historyDays: 1 })
  expect((await alice.messagePage(sync.rid)).messages).toHaveLength(160)
  expect((await bob.messagePage(sync.rid)).messages).toHaveLength(0)
})

it('opens a v2 database without resetting its registry or dropping cache metadata', async () => {
  const name = crypto.randomUUID()
  const existing = await openDB(name, 2, {
    upgrade(db) {
      db.createObjectStore('registry')
      db.createObjectStore('meta', { keyPath: 'id' })
      db.createObjectStore('body')
      db.createObjectStore('previewKeys')
    },
  })
  await existing.put('registry', 'snapshot', 'accounts')
  await existing.put('meta', { id: 'key', group: 'room', time: 1 })
  existing.close()
  const db = new DeviceStorage(name)
  devices.push(db)
  expect(await db.registry()).toBe('snapshot')
  expect((await db.historyPage('room')).rows.map(row => row.id)).toEqual(['key'])
})
