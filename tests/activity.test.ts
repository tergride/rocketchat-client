import { afterEach, expect, test, vi } from 'vitest'
import { RoomActivity } from '../src/app/messages/activity'
import { draftKey } from '../src/domain/history'
import type { ParticipantActivity } from '../src/domain/model'
import { decodeEvent } from '../src/rocket/realtime'

const frame = (actions: unknown, thread?: unknown, eventName = 'r/user-activity') => decodeEvent({
  collection: 'stream-notify-room', fields: { eventName, args: ['Pat', actions, { tmid: thread }] },
}, 'me', 'r')

afterEach(() => { vi.useRealTimers() })

test('activity snapshots follow Rocket.Chat priority and stay in the addressed room and thread', () => {
  expect(frame(['user-typing', 'user-uploading', 'user-recording'], 't')).toEqual({
    kind: 'room-activity', rid: 'r', thread: 't', name: 'Pat', activity: 'recording',
  })
  expect(frame(['user-playing', 'user-typing'])).toMatchObject({ activity: 'typing' })
  expect(frame(['user-uploading'])).toMatchObject({ activity: 'uploading' })
  expect(frame([])).toMatchObject({ activity: undefined })
  expect(frame(true, undefined, 'r/typing')).toMatchObject({ activity: 'typing' })
  expect(frame(['user-typing'], {}, 'r/user-activity')).toBeUndefined()
  expect(frame(true)).toBeUndefined()
  expect(frame([], 't', 'other/user-activity')).toBeUndefined()
  expect(frame([], 't', 'r/user-activity/other')).toBeUndefined()
})

function create() {
  vi.useFakeTimers()
  const visible = new Map<string, ParticipantActivity[]>()
  const roomActivity = vi.fn()
  const tracker = new RoomActivity(visible, () => 'r', () => 'Pat', () => true, () => ({ roomActivity }))
  return { visible, tracker, roomActivity }
}

test('self echoes and stale renewals cannot replace other participants or survive a lost stop event', () => {
  const { visible, tracker } = create()
  const event = { kind: 'room-activity', rid: 'r', name: 'Kim', activity: 'typing' } as const
  tracker.receive({ ...event, rid: 'other' })
  tracker.receive({ ...event, name: 'Pat' })
  expect(visible.size).toBe(0)
  tracker.receive(event)
  tracker.receive({ ...event, thread: 't' })
  tracker.receive({ ...event, name: 'Lee' })
  vi.advanceTimersByTime(11000)
  tracker.receive({ ...event, activity: 'uploading' })
  tracker.receive({ ...event, thread: 't', activity: undefined })
  expect(visible.size).toBe(1)
  vi.advanceTimersByTime(4000)
  expect(visible.get(draftKey('r'))).toEqual([{ name: 'Kim', activity: 'uploading' }])
  vi.advanceTimersByTime(11000)
  expect(visible.size).toBe(0)
  expect(vi.getTimerCount()).toBe(0)
})

test('typing expires independently and concurrent uploads stop together, with no renewals after leaving', () => {
  const { tracker, roomActivity } = create()
  tracker.typing('r', true)
  tracker.typing('r', true)
  tracker.typing('old', true)
  expect(roomActivity).toHaveBeenCalledOnce()
  const first = tracker.start('r', 'uploading')
  const second = tracker.start('r', 'uploading')
  tracker.start('r', 'recording', 't')
  vi.advanceTimersByTime(5100)
  expect(roomActivity).toHaveBeenCalledWith('r', 'Pat', ['uploading'], undefined)
  roomActivity.mockClear()
  first?.()
  first?.()
  expect(roomActivity).not.toHaveBeenCalled()
  second?.()
  expect(roomActivity).toHaveBeenLastCalledWith('r', 'Pat', [], undefined)
  tracker.clear()
  expect(roomActivity).toHaveBeenLastCalledWith('r', 'Pat', [], 't')
  expect(vi.getTimerCount()).toBe(0)
})
