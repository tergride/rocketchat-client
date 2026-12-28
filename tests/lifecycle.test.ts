import 'fake-indexeddb/auto'
import { AccountStorage, DeviceStorage } from '../src/storage/database'
import { Credentials } from '../src/storage/secure'
import { expect, test, vi } from 'vitest'
import { Workspace } from '../src/app/sessions/workspace'
import { attachment, invalidateDownloads } from '../src/app/messages/media'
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
