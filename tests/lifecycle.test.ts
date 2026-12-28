import 'fake-indexeddb/auto'
import { AccountStorage, DeviceStorage } from '../src/storage/database'
import { Credentials } from '../src/storage/secure'
import { expect, test, vi } from 'vitest'
import { Workspace } from '../src/app/sessions/workspace'
import { attachment, invalidateDownloads, saveAttachment } from '../src/app/messages/media'
import { DemoClient, demoServer } from '../src/demo/workspace'
import type { Attachment, Page } from '../src/domain/model'
import { accountDefaults, defaults } from '../src/domain/settings'
import { message, room, user } from './fixtures'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}

function workspace(disk?: AccountStorage) {
  const notice = vi.fn()
  const ws = new Workspace({
    identity: { key: 'example', user, server: { ...demoServer }, preference: 'default' },
    disk, client: new DemoClient(), demo: true, settings: accountDefaults(), preferences: defaults(),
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
