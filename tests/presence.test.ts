import { expect, test, vi } from 'vitest'
import { PresenceStream } from '../src/rocket/presence'

test('presence waits for its own publication before the snapshot and restarts the watch list on reconnect', async () => {
  const started = vi.fn()
  const send = vi.fn(() => 'main')
  const stream = new PresenceStream(send)
  stream.update(['me', 'peer'])
  stream.connect()
  void stream.ready()?.then(started)
  stream.receive({ msg: 'ready', subs: ['other'] })
  await Promise.resolve()
  expect(started).not.toHaveBeenCalled()
  stream.receive({ msg: 'ready', subs: ['main'] })
  await Promise.resolve()
  expect(started).toHaveBeenCalledOnce()
  stream.disconnect()
  stream.connect()
  expect(send).toHaveBeenCalledTimes(2)
  expect(send).toHaveBeenLastCalledWith({ added: ['me', 'peer'], removed: [] })
  stream.disconnect()
})

test('normal incremental nosub ends quietly, rate limiting rebases retries on the latest observed IDs', async () => {
  vi.useFakeTimers()
  try {
    let id = 0
    const send = vi.fn(() => String(++id))
    const stream = new PresenceStream(send)
    stream.update(['me'])
    stream.connect()
    stream.receive({ msg: 'ready', subs: ['1'] })
    stream.update(['me', 'peer'])
    stream.receive({ msg: 'nosub', id: '2' })
    stream.update(['me', 'new'])
    stream.receive({ msg: 'nosub', id: '3', error: { error: 'too-many-requests', details: { timeToReset: 1500 } } })
    stream.update(['me', 'another'])
    await vi.advanceTimersByTimeAsync(1599)
    expect(send).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(1)
    expect(send).toHaveBeenLastCalledWith({ added: ['another'], removed: ['peer'] })
    stream.disconnect()
  } finally { vi.useRealTimers() }
})
