import { describe, expect, it, vi } from 'vitest'
import { Feeds } from '../src/app/messages/history'
import type { Client, HistoryPage, Page } from '../src/domain/model'
import { message, room } from './fixtures'

function setup(client: Pick<Client, 'changes' | 'history' | 'historyContext' | 'threadContext' | 'serverTime'>) {
  const active = room()
  const feeds = new Feeds({
    client, current: () => active.id, rooms: () => [active], online: () => true,
    error: error => { throw error }, revoked: vi.fn(), received: vi.fn(), updated: vi.fn(),
  })
  return { feeds, active }
}

describe('room history synchronization', () => {
  it('continues the pending pass across frequent polling and stops work after a purge', async () => {
    vi.useFakeTimers()
    try {
      const visited: string[] = []
      const rooms = [room('current'), room('recent'), room('unread', { unread: 2 }), room('old'), room('never')]
      const feeds = new Feeds({
        client: {
          async history(r) { visited.push(r.id); return { messages: [], more: false } },
          async changes() { return { updated: [], deleted: [] } },
        },
        online: () => true, current: () => 'current', rooms: () => rooms, received: vi.fn(),
        updated: vi.fn(), revoked: vi.fn(), error: error => { throw error },
      })
      for (const [i, rid] of ['old', 'recent', 'unread'].entries()) {
        feeds.sync.set(rid, { rid, since: 500, viewed: 100 + i, more: true })
      }
      for (let i = 0; i < 6; i++) {
        feeds.background()
        await vi.advanceTimersByTimeAsync(400)
      }
      expect(visited.filter(id => id !== 'current').slice(0, 3)).toEqual(['unread', 'recent', 'old'])
      expect(visited).not.toContain('never')
      feeds.clear()
      const size = visited.length
      await vi.advanceTimersByTimeAsync(5000)
      expect(visited).toHaveLength(size)
    } finally { vi.useRealTimers() }
  })

  it('paginates the contiguous window independently of older search hits and edits', async () => {
    const history = vi.fn(async (_room, before?: number): Promise<Page> => before
      ? { messages: [message('gap', { time: 600 })], more: false }
      : { messages: [message('edge', { time: 800 }), message('recent', { time: 1000 })], more: true })
    const { feeds, active } = setup({
      history, serverTime: () => 60000,
      changes: async () => ({ updated: [message('edited', { time: 200 })], deleted: [] }),
    })
    await feeds.refresh(active.id)
    await feeds.apply(active.id, { updated: [message('result', { time: 100 })], deleted: [] })
    await feeds.refresh(active.id)
    await feeds.older(active)
    expect(history).toHaveBeenLastCalledWith(active, 800)
    expect(feeds.get(active.id).map(m => m.id)).toEqual(['result', 'edited', 'gap', 'edge', 'recent'])
    expect(feeds.sync.get(active.id)?.more).toBe(false)
  })

  it('skips pages already covered by the overlapping sync without skipping earlier edits', async () => {
    const history = vi.fn(async (_room, before?: number): Promise<Page> => before
      ? { messages: [], more: false }
      : { messages: [message('recent', { time: 59000 })], more: true })
    const { feeds, active } = setup({
      history, serverTime: () => 60000,
      changes: async () => ({ updated: [
        message('recent', { time: 59000 }), message('included', { time: 55555 }),
        message('edit', { time: 53500 }), message('reply', { time: 55111, thread: 'root' }),
      ], deleted: [] }),
    })
    await feeds.refresh(active.id)
    await feeds.refresh(active.id)
    await feeds.older(active)
    expect(history).toHaveBeenLastCalledWith(active, 55555)
  })

  it('includes millisecond ties at page boundaries and stops on a repeated page', async () => {
    const same = ['a', 'b', 'c', 'd'].map(id => message(id, { time: 600 }))
    const history = vi.fn(async (_room, _before?: number, offset = 0): Promise<Page> =>
      ({ messages: same.slice(Math.min(offset, 2), Math.min(offset, 2) + 2), more: true }))
    const { feeds, active } = setup({
      history, serverTime: () => 60000, changes: async () => ({ updated: [], deleted: [] }),
    })
    await feeds.refresh(active.id)
    await feeds.older(active)
    expect(feeds.sync.get(active.id)?.oldestOffset).toBe(2)
    await feeds.older(active)
    expect(history).toHaveBeenLastCalledWith(active, 600, 2)
    expect(feeds.get(active.id).map(m => m.id).sort()).toEqual(['a', 'b', 'c', 'd'])
    await feeds.older(active)
    expect(feeds.sync.get(active.id)?.more).toBe(false)
  })

  it('keeps main and thread reading positions independent across refresh and purge', async () => {
    const { feeds, active } = setup({
      history: async () => ({ messages: [message('root')], more: false }), serverTime: () => 60000,
      changes: async () => ({ updated: [], deleted: [] }),
    })
    await feeds.refresh(active.id)
    feeds.remember(active.id, undefined, { mid: 'root', top: -21 })
    feeds.remember(active.id, 'root', { mid: 'reply', top: -13 })
    await feeds.refresh(active.id)
    expect(feeds.position(active.id)?.top).toBe(-21)
    feeds.remember(active.id)
    expect(feeds.position(active.id)).toBeUndefined()
    expect(feeds.position(active.id, 'root')?.mid).toBe('reply')
    feeds.reset(active.id)
    expect(feeds.position(active.id, 'root')).toBeUndefined()
  })

  it('extends an unread window in both directions without changing the live history cursor', async () => {
    const historyContext = vi.fn<NonNullable<Client['historyContext']>>()
      .mockResolvedValueOnce({ messages: [message('first', { time: 510 }), message('before', { time: 490 })], previous: 'p', next: 'n' })
      .mockResolvedValueOnce({ messages: [message('another-room', { time: 50, rid: 'private' }), message('old', { time: 270 })], next: 'unused' })
      .mockResolvedValueOnce({ messages: [message('later', { time: 750 })], next: 'n2', previous: 'unused' })
      .mockResolvedValueOnce({ messages: [message('later', { time: 750 })], next: 'n2' })
    const { feeds, active } = setup({
      historyContext, history: async () => ({ messages: [message('tail')], more: true }), changes: vi.fn(),
    })
    await feeds.refresh(active.id)
    const around = await feeds.context(active.id, { lastSeen: 500 })
    expect(around).toEqual({ from: 490, to: 510, unreadSince: 500, previous: 'p', next: 'n' })
    const previous = await feeds.context(active.id, { previous: 'p' }, around)
    const next = await feeds.context(active.id, { next: 'n' }, previous)
    expect(next).toEqual({ from: 270, to: 750, unreadSince: 500, previous: undefined, next: 'n2' })
    await expect(feeds.context(active.id, { next: 'n2' }, next)).rejects.toMatchObject({ reason: 'invalid' })
    expect(feeds.get(active.id).map(m => m.id)).toEqual(['old', 'before', 'first', 'later', 'tail'])
    expect(feeds.sync.get(active.id)).toMatchObject({ oldest: 1000, more: true })
  })

  it('follows thread anchors without merging a different thread or advancing the room cursor', async () => {
    const reply = (id: string, time: number) => message(id, { time, thread: 'root' })
    const threadContext = vi.fn<NonNullable<Client['threadContext']>>()
      .mockResolvedValueOnce({ messages: [
        message('other', { thread: 'different' }), reply('hit', 500), reply('right', 600),
        message('foreign', { rid: 'elsewhere', thread: 'root' }),
      ], previous: 'hit', next: 'right' })
      .mockResolvedValueOnce({ messages: [reply('left', 400), reply('hit', 500)], next: 'hit' })
      .mockResolvedValueOnce({ messages: [reply('right', 600), reply('last', 700)], previous: 'right' })
    const { feeds, active } = setup({
      threadContext, history: async () => ({ messages: [message('tail')], more: true }), changes: vi.fn(),
    })
    await feeds.refresh(active.id)
    const around = await feeds.context(active.id, { aroundId: 'hit' }, undefined, 'root')
    const earlier = await feeds.context(active.id, { previous: 'hit' }, around, 'root')
    expect(earlier).toMatchObject({ from: 400, to: 600, previous: undefined, next: 'right' })
    const later = await feeds.context(active.id, { next: 'right' }, earlier, 'root')
    expect(later).toMatchObject({ from: 400, to: 700, previous: undefined, next: undefined })
    expect(threadContext.mock.calls).toEqual(['hit', 'hit', 'right'].map(id => [active.id, 'root', id]))
    expect(feeds.get(active.id).map(m => m.id)).toEqual(['left', 'hit', 'right', 'last', 'tail'])
    expect(feeds.sync.get(active.id)).toMatchObject({ oldest: 1000, more: true })
  })

  it('ignores a pending jump to a search hit after revocation', async () => {
    let finish!: (page: HistoryPage) => void
    const request = new Promise<HistoryPage>(resolve => { finish = resolve })
    const { feeds, active } = setup({ history: vi.fn(), changes: vi.fn(), historyContext: () => request })
    const pending = feeds.context(active.id, { aroundId: 'target' })
    feeds.reset(active.id)
    finish({ messages: [message('target')] })
    expect(await pending).toBeUndefined()
    expect(feeds.get(active.id)).toEqual([])
  })

  it('does not reinsert a deleted message when a history request finishes late', async () => {
    let finish!: (page: Page) => void
    const waiting = new Promise<Page>(resolve => { finish = resolve })
    const { feeds, active } = setup({
      history: () => waiting, changes: async () => ({ updated: [], deleted: [] }),
    })
    const pending = feeds.refresh(active.id)
    await feeds.apply(active.id, { updated: [], deleted: ['gone'] })
    finish({ messages: [message('gone'), message('preserved')], more: false })
    await pending
    expect(feeds.get(active.id).map(m => m.id)).toEqual(['preserved'])
  })

  it('keeps the pagination boundary when synchronization starts during an older page', async () => {
    let finish!: (page: Page) => void
    const pending = new Promise<Page>(resolve => { finish = resolve })
    const changes = vi.fn(async () => ({ updated: [], deleted: [] }))
    const { feeds, active } = setup({ history: () => pending, changes })
    feeds.messages.set(active.id, [message('recent', { time: 800 })])
    feeds.sync.set(active.id, { rid: active.id, viewed: 1, since: 500, oldest: 800, more: true })
    const older = feeds.older(active)
    const refresh = feeds.refresh(active.id)
    await Promise.resolve()
    expect(changes).not.toHaveBeenCalled()
    finish({ messages: [message('previous', { time: 200 })], more: false })
    await Promise.all([older, refresh])
    expect(changes).toHaveBeenCalledOnce()
    expect(feeds.sync.get(active.id)).toMatchObject({ oldest: 200, more: false })
    expect(feeds.loading.has(active.id)).toBe(false)
  })

  it('cannot release the loading state of a reopened room through an obsolete page', async () => {
    let finish!: (page: Page) => void
    let finishNew!: (page: Page) => void
    const old = new Promise<Page>(resolve => { finish = resolve })
    const fresh = new Promise<Page>(resolve => { finishNew = resolve })
    const { feeds, active } = setup({
      history: vi.fn().mockReturnValueOnce(old).mockReturnValueOnce(fresh),
      changes: async () => ({ updated: [], deleted: [] }),
    })
    const previous = feeds.older(active)
    feeds.reset(active.id)
    const current = feeds.refresh(active.id)
    finish({ messages: [message('obsolete')], more: false })
    await previous
    expect(feeds.loading.has(active.id)).toBe(true)
    finishNew({ messages: [message('new')], more: false })
    await current
    expect(feeds.get(active.id).map(item => item.id)).toEqual(['new'])
  })

  it('discards late history after a room is revoked even if it is opened again', async () => {
    let finish!: (page: Page) => void
    const waiting = new Promise<Page>(resolve => { finish = resolve })
    const { feeds, active } = setup({
      history: () => waiting, changes: async () => ({ updated: [], deleted: [] }),
    })
    const pending = feeds.refresh(active.id)
    await Promise.resolve()
    await Promise.resolve()
    feeds.reset(active.id)
    finish({ messages: [message('forbidden')], more: false })
    await pending
    expect(feeds.get(active.id)).toEqual([])
    expect(feeds.sync.has(active.id)).toBe(false)
  })
})
