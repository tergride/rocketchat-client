import { describe, expect, it, vi } from 'vitest'
import { Feeds } from '../src/app/history'
import type { Client, Page } from '../src/domain/model'
import { message, room } from './fixtures'

function setup(client: Pick<Client, 'changes' | 'history' | 'serverTime'>) {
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
