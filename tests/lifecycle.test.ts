import 'fake-indexeddb/auto'
import { AccountStorage, DeviceStorage } from '../src/storage/database'
import { Credentials } from '../src/storage/secure'
import { expect, test, vi } from 'vitest'
import { Workspace } from '../src/app/sessions/workspace'
import { attachment, invalidateDownloads, saveAttachment } from '../src/app/messages/media'
import { RocketClient } from '../src/rocket/client'
import type { Attachment, Page } from '../src/domain/model'
import { accountDefaults, defaults } from '../src/domain/settings'
import { message, room, server, user } from './fixtures'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}

function workspace(disk?: AccountStorage) {
  const notice = vi.fn()
  const ws = new Workspace({
    identity: { key: 'example', user, server: { ...server }, preference: 'default' },
    disk, client: new RocketClient(server, { userId: user.id, token: 'test' }, user), settings: accountDefaults(), preferences: defaults(),
    notice, saved: vi.fn(), notify: vi.fn(), expired: vi.fn(), storageChanged: vi.fn(),
  })
  ws.state.connection = 'live'
  ws.state.rooms = [room()]
  ws.state.current = 'general'
  return { ws, notice }
}

test.each(['early', 'late', 'error'])('reopening a thread rejects stale %s completion', async timing => {
  const { ws, notice } = workspace()
  const root = message('root')
  const stale = deferred<Page>()
  const fresh = deferred<Page>()
  const page = { messages: [message('reply', { thread: root.id })], more: true }
  const thread = vi.spyOn(ws.client, 'thread').mockReturnValueOnce(stale.promise)
    .mockReturnValueOnce(fresh.promise).mockResolvedValue({ messages: [], more: false })
  ws.feeds.messages.set('general', [root])
  const first = ws.threads.openThread(root)
  ws.threads.closePanel()
  const second = ws.threads.openThread(root)
  if (timing === 'late') {
    fresh.resolve(page)
    await second
  }
  if (timing === 'error') stale.reject(new Error('stale'))
  else stale.resolve({ messages: [message('obsolete', { thread: root.id })], more: true })
  await first
  if (timing !== 'late') {
    expect(ws.state.threadLoading).toBe(true)
    fresh.resolve(page)
    await second
  }
  expect(notice).not.toHaveBeenCalled()
  expect(ws.messages.map(m => m.id)).not.toContain('obsolete')
  await ws.threads.moreThread()
  expect(thread.mock.calls.map(([, offset]) => offset)).toEqual([0, 0, 1])
  ws.stop()
})

test('closing one viewer keeps the shared transfer alive and isolates late progress and retry', async () => {
  const { ws } = workspace()
  const file: Attachment = { type: 'video/webm', name: 'clip.webm', size: 15, kind: 'video', url: '/clip' }
  const first = new AbortController()
  const other = new AbortController()
  const progress = vi.fn()
  const state = deferred<Blob>()
  const api = vi.spyOn(ws.client, 'asset').mockReturnValue(state.promise)
  const read = (signal: AbortSignal) => attachment(ws, 'general', file, false, 0, { signal, progress })
  const one = read(first.signal)
  await Promise.resolve()
  const shared = api.mock.calls[0]![2]!
  shared.progress!(4)
  const two = read(other.signal)
  await Promise.resolve()
  expect(progress.mock.calls).toEqual([[4], [4]])
  first.abort()
  await expect(one).rejects.toMatchObject({ reason: 'cancel' })
  expect(shared.signal.aborted).toBe(false)
  shared.progress!(7)
  expect(progress.mock.calls).toEqual([[4], [4], [7]])
  expect(api).toHaveBeenCalledOnce()
  other.abort()
  await expect(two).rejects.toMatchObject({ reason: 'cancel' })
  expect(shared.signal.aborted).toBe(true)
  const retry = deferred<Blob>()
  api.mockReturnValueOnce(retry.promise)
  const fresh = read(new AbortController().signal)
  await Promise.resolve()
  state.resolve(new Blob(['old']))
  shared.progress!(15)
  await Promise.resolve()
  const save = attachment(ws, 'general', file, false)
  const fileData = new Blob(['fresh'])
  retry.resolve(fileData)
  await expect(fresh).resolves.toBe(fileData)
  await expect(save).resolves.toBe(fileData)
  expect(api).toHaveBeenCalledTimes(2)
  expect(progress).toHaveBeenCalledTimes(3)
  ws.stop()
})

test('room access revocation and session shutdown stop only affected media, without waiting for a response', async () => {
  const { ws } = workspace()
  ws.state.rooms.push(room('another'))
  const file: Attachment = { type: 'image/png', name: 'a.png', size: 2, kind: 'image', url: '/a.png' }
  const api = vi.spyOn(ws.client, 'asset').mockReturnValue(deferred<Blob>().promise)
  const first = attachment(ws, 'general', file, true, 1)
  const second = attachment(ws, 'another', file, false)
  await Promise.resolve()
  ws.invalidateRoomMedia('general')
  await expect(first).rejects.toMatchObject({ reason: 'cancel' })
  expect(api.mock.calls.map(call => call[2]?.signal.aborted)).toEqual([true, false])
  ws.stop()
  await expect(second).rejects.toMatchObject({ reason: 'cancel' })
  expect(api.mock.calls[1]![2]?.signal.aborted).toBe(true)
})

test('clearing one media category detaches its pending download only for that session', async () => {
  const { ws } = workspace()
  const second = workspace().ws
  const request = deferred<Blob>()
  const image: Attachment = { type: 'image/png', name: 'a.png', size: 2, kind: 'image', url: '/a.png' }
  const download = (session: Workspace, file = image) => attachment(session, 'general', file, false)
  const api = vi.spyOn(ws.client, 'asset').mockReturnValue(request.promise)
  vi.spyOn(second.client, 'asset').mockReturnValue(request.promise)
  const first = download(ws)
  const unrelated = download(ws, { ...image, kind: 'audio', url: '/sound' })
  const other = download(second)
  await Promise.resolve()
  expect(api).toHaveBeenCalledTimes(2)
  invalidateDownloads(ws, 'image')
  const replacement = new Blob(['new'])
  api.mockResolvedValueOnce(replacement)
  const fresh = download(ws)
  const stale = new Blob(['old'])
  request.resolve(stale)
  await expect(first).rejects.toMatchObject({ reason: 'cancel' })
  await expect(other).resolves.toBe(stale)
  await expect(unrelated).resolves.toBe(stale)
  await expect(fresh).resolves.toBe(replacement)
  ws.stop()
  second.stop()
})

test('sync after two offline restarts reconciles deletions as well as edited messages', async () => {
  const key = crypto.randomUUID()
  const db = new DeviceStorage(key)
  const disk = new AccountStorage(db, key, await new Credentials(key).encryptionKey(true))
  const state = { rid: 'general', viewed: Date.now(), since: 500, more: false, oldest: 100 }
  const original = message('edited', { time: 100, updated: 100 })
  await disk.saveChanges(state, [original, message('removed', { time: 200 })])
  for (let restart = 0; restart < 2; restart++) {
    await db.close()
    const { ws } = workspace(disk)
    try {
      ws.state.connection = 'offline'
      await ws.feeds.restore()
      await ws.feeds.load(state.rid, true)
      expect(ws.messages.map(m => m.id)).toEqual(['edited', 'removed'])
      if (!restart) continue
      const changes = vi.spyOn(ws.client, 'changes').mockResolvedValue({
        updated: [{ ...original, updated: 900, text: 'revision' }], deleted: ['removed'],
      })
      ws.state.connection = 'live'
      await ws.feeds.refresh(state.rid)
      expect(changes).toHaveBeenCalledWith(state.rid, state.since)
      expect(ws.messages.map(m => m.text)).toEqual(['revision'])
    } finally { ws.stop() }
  }
  await db.close()
  expect((await disk.messagePage(state.rid)).messages.map(m => m.text)).toEqual(['revision'])
  await db.close()
})

test('a failed cache checkpoint keeps a newer reading position and reports storage trouble', async () => {
  const key = crypto.randomUUID()
  const db = new DeviceStorage(key)
  const disk = new AccountStorage(db, key, await new Credentials(key).encryptionKey(true))
  const { ws, notice } = workspace(disk)
  try {
    const write = deferred<void>()
    vi.spyOn(disk, 'saveChanges').mockReturnValueOnce(write.promise)
    const previous = { rid: 'general', viewed: 1, since: 500, oldest: 120, more: true }
    ws.feeds.sync.set('general', previous)
    const pending = ws.feeds.apply('general', { updated: [message('recent')], deleted: [] },
      { ...previous, since: 900, more: false })
    ws.feeds.remember('general', undefined, { mid: 'recent', top: -23 })
    const quota = new DOMException('Write rejected', 'QuotaExceededError')
    write.reject(quota)
    await expect(pending).rejects.toBe(quota)
    expect(ws.feeds.sync.get('general')).toMatchObject(previous)
    expect(ws.feeds.position('general')).toMatchObject({ mid: 'recent', top: -23 })
    expect(notice).toHaveBeenCalledWith('errors.saveData')
  } finally {
    ws.feeds.reset('general')
    ws.stop()
    await db.close()
  }
})

test('closing a protected room prevents saving a previously loaded attachment', async () => {
  const { ws } = workspace()
  const file: Attachment = {
    type: 'image/png', name: 'a.png', size: 2, kind: 'image', url: '/a.png',
    encryption: { key: {}, iv: '', hash: '' },
  }
  ws.room!.encrypted = true
  ws.room!.keyState = 'waiting'
  await expect(saveAttachment(ws, 'general', file, new Blob(['ok']))).rejects.toMatchObject({ reason: 'denied' })
  ws.stop()
})

test('clearing media during cache persistence cancels the completed download', async () => {
  const key = crypto.randomUUID()
  const db = new DeviceStorage(key)
  const disk = new AccountStorage(db, key, await new Credentials(key).encryptionKey(true))
  const { ws } = workspace(disk)
  try {
    const writing = deferred<void>()
    vi.spyOn(disk, 'media').mockResolvedValue(undefined)
    vi.spyOn(ws.client, 'asset').mockResolvedValue(new Blob(['ok']))
    const saving = vi.spyOn(disk, 'saveMedia').mockReturnValue(writing.promise)
    const file: Attachment = { type: 'image/png', name: 'a.png', size: 2, kind: 'image', url: '/a.png' }
    const result = attachment(ws, 'general', file, false)
    await vi.waitFor(() => expect(saving).toHaveBeenCalledOnce())
    invalidateDownloads(ws, 'media')
    writing.resolve()
    await expect(result).rejects.toMatchObject({ reason: 'cancel' })
  } finally {
    ws.stop()
    await db.close()
  }
})

test('offline search and thread replies use older cached pages without loading the entire room', async () => {
  const key = crypto.randomUUID()
  const db = new DeviceStorage(key)
  const disk = new AccountStorage(db, key, await new Credentials(key).encryptionKey(true))
  const { ws } = workspace(disk)
  try {
    const sync = { rid: 'general', since: 1, viewed: Date.now(), more: false }
    const items = Array.from({ length: 500 }, (_, i) => message(String(i), { time: 1000 + i }))
    await disk.saveChanges(sync, [message('old', { time: 100, text: 'архив', replies: 1 }),
      message('reply', { time: 101, thread: 'old' }), ...items])
    ws.state.connection = 'offline'
    await ws.feeds.restore()
    await ws.feeds.load(sync.rid, true)
    expect(ws.messages).toHaveLength(160)
    const result = await ws.actions.list('search', 'all', 'архив', 0)
    expect(result.messages.map(m => m.id)).toEqual(['old'])
    await ws.threads.openThread(result.messages[0]!)
    expect(ws.messages.find(m => m.id === 'reply')?.thread).toBe('old')
    expect(ws.messages).toHaveLength(162)
    await ws.feeds.older(ws.room!)
    expect(ws.messages).toHaveLength(322)
  } finally {
    ws.stop()
    await db.close()
  }
})

test('read events survive stale history, respect the room boundary, thread and timeline mirror', async () => {
  const { ws } = workspace()
  const records = [
    message('a', { unread: true }), message('b', { unread: true, thread: 'x' }),
    message('c', { unread: true, thread: 'y', mirror: true }), message('d', { unread: true, thread: 'y' }),
    message('e', { unread: true, time: 1100 }),
  ]
  ws.feeds.messages.set('general', records)
  const flags = () => Object.fromEntries(ws.messages.map(m => [m.id, m.unread]))
  await ws.feeds.read({ rid: 'other', until: 2000 })
  expect(ws.messages).toBe(records)
  await ws.feeds.read({ rid: 'general', until: 1100 })
  expect(flags()).toEqual({ a: false, b: true, c: false, d: true, e: true })
  await ws.feeds.read({ rid: 'general', thread: 'x', until: 1200 })
  await ws.feeds.read({ rid: 'general', thread: 'x', until: 900 })
  await ws.feeds.apply('general', { updated: [...records, message('f', { unread: true, time: 1100, thread: 'x' })], deleted: [] })
  expect(flags()).toEqual({ a: false, b: false, c: false, d: true, e: true, f: false })
  ws.feeds.reset('general')
  await ws.feeds.apply('general', { updated: [message('a', { unread: true })], deleted: [] })
  expect(flags()).toEqual({ a: true })
  ws.stop()
})
