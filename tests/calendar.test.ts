import { expect, test, vi } from 'vitest'
import { Calendar } from '../src/rocket/calendar'
import { decodeEvent } from '../src/rocket/realtime'

test('calendar isolates owners, strips unsafe links and keeps externally managed meetings read only', async () => {
  const event = { uid: 'me', startTime: '2026-03-01T10:00:00Z', _id: 'm', subject: 'Demo', meetingUrl: 'file:///path', source: 'outlook' }
  const get = vi.fn(async () => ({ data: [event, { ...event, uid: 'other' }, { ...event, startTime: 'invalid' }], event }))
  const post = vi.fn()
  const calendar = new Calendar({ get, post }, 'me')
  const rows = await calendar.list(Date.now())
  expect(rows).toHaveLength(1)
  const item = rows[0]!
  expect(item).toMatchObject({ title: 'Demo', imported: true, link: '' })
  await expect(calendar.save(item)).rejects.toMatchObject({ reason: 'denied' })
  await expect(calendar.remove(item)).rejects.toMatchObject({ reason: 'denied' })
  await expect(calendar.get('stale')).rejects.toMatchObject({ reason: 'invalid' })
  await expect(calendar.save({ ...item, imported: false, end: item.start })).rejects.toMatchObject({ reason: 'invalid' })
  expect(post).not.toHaveBeenCalled()
})

test('calendar notifications are scoped to one user and do not forward private meeting details', () => {
  const payload = { _id: 'event', startTimeUtc: '2026-11-02T18:00:00Z' }
  const fields = { eventName: 'me/calendar', args: [{ title: 'Private', text: 'Private', payload }] }
  const frame = { collection: 'stream-notify-user', fields }
  expect(decodeEvent(frame, 'me', undefined)).toEqual({ kind: 'calendar', id: 'event', start: Date.parse(payload.startTimeUtc) })
  expect(decodeEvent(frame, 'other', undefined)).toBeUndefined()
})
