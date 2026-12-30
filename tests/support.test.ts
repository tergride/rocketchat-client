import { describe, expect, it } from 'vitest'
import { conversationRights } from '../src/domain/support/service'
import { decodeRooms } from '../src/rocket/decode'
import { conversation, removalFilter } from '../src/rocket/support/service'
import { decodeEvent } from '../src/rocket/realtime'

const user = { id: 'myself', username: 'operator', name: 'Agent' }
const live = {
  _id: 'room', t: 'l', fname: 'Guest', open: true, v: { _id: 'visitor', username: 'guest-1', token: 'exclude-me' },
  servedBy: { _id: user.id }, lastMessage: { rid: 'room', msg: 'New conversation' },
}

describe('Visitor conversations', () => {
  it('requires explicit workspace support, visitor room type and a subscription, never retaining tokens', () => {
    const sub = [{ rid: live._id, t: 'l' }]
    expect(decodeRooms([live], sub, user)).toHaveLength(0)
    expect(decodeRooms([{ ...live, t: 'p' }], sub, user, undefined, true)).toHaveLength(0)
    expect(decodeRooms([live], [], user, undefined, true)).toHaveLength(0)
    const rooms = decodeRooms([live], sub, user, undefined, true)
    expect(rooms[0]).toMatchObject({ title: 'Guest', visitorId: 'visitor', type: 'l' })
    expect(JSON.stringify([rooms, conversation(live)])).not.toContain('exclude-me')
    const closed = { ...live, open: undefined, closedAt: new Date().toISOString() }
    expect(decodeRooms([closed], sub, user, undefined, true)[0]).toMatchObject({ archived: true, readOnly: true })
  })

  it('does not infer transfer, transcript or supervisor privileges from agent status', () => {
    const allow = (right: string) => ['view-l-room', 'close-livechat-room'].includes(right)
    const room = conversation(live)
    expect(conversationRights(room, user.id, allow, true)).toMatchObject({
      close: true, edit: true, transfer: false, requeue: true, transcript: false,
    })
    expect(conversationRights(room, 'peer', allow, true)).toMatchObject({ close: false, edit: false, requeue: false })
    expect(conversationRights({ ...room, open: false }, user.id, () => true, true).close).toBe(false)
    expect(conversationRights({ ...room, inquiry: 'q' }, user.id, () => true, false).take).toBe(false)
  })

  it('requires an explicit global scope and distinct rights to remove a closed conversation', () => {
    expect(() => removalFilter({ kind: 'departments', ids: [] })).toThrow()
    expect(() => removalFilter({ kind: 'departments', ids: ['one', ''] })).toThrow()
    expect(removalFilter({ kind: 'departments', ids: ['one', 'one'] })).toEqual({ departmentIds: ['one'] })
    expect(removalFilter({ kind: 'all' })).toEqual({})
    const room = conversation(live)
    const closed = { ...room, open: false }
    expect(conversationRights(room, user.id, () => true, true).remove).toBe(false)
    expect(conversationRights(closed, user.id, right => right === 'remove-closed-livechat-rooms', true).remove).toBe(false)
    expect(conversationRights(closed, user.id, right => right === 'remove-closed-livechat-room', true).remove).toBe(true)
  })

  it('uses the queue stream only to invalidate the authenticated snapshot', () => {
    const frame = (eventName: string) => ({
      collection: 'stream-livechat-inquiry-queue-observer', fields: { eventName, args: [{ ...live, type: 'changed' }] },
    })
    expect(decodeEvent(frame('agent/another'), user.id, undefined)).toBeUndefined()
    expect(decodeEvent(frame('public'), user.id, undefined)).toEqual({ kind: 'inquiries' })
  })
})
