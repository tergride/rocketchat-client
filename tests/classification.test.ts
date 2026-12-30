import { expect, test } from 'vitest'
import { canWrite } from '../src/domain/history'
import { hasRoomRestrictions } from '../src/rocket/classification'
import { decodeRooms } from '../src/rocket/decode'
import { messageActions } from '../src/domain/permissions'
import { linkableChannel, managementRights } from '../src/domain/room-settings'
import { message, server, user } from './fixtures'

test('protects historical restrictions regardless of build, license or visibility of attributes', () => {
  for (const flags of [{ abacAttributesRedacted: true }, { abacAttributes: [{}] }, { abacAttributes: 'unknown' }, { hasAbacAttributes: true }]) {
    const data = { _id: 'room', name: 'room', t: 'p', ...flags }
    const [active] = decodeRooms([data], [{ rid: data._id, roles: ['owner'] }], user)
    expect(active).toMatchObject({ abac: true, readOnly: true })
    expect(canWrite({ ...active!, readOnly: false })).toBe('errors.classificationRequired')
    expect(linkableChannel(active!)).toBe(false)
    expect(managementRights(active!, () => true).operations).toEqual([])
    expect(managementRights({ ...active!, type: 'd' }, () => true).edit).toBe(false)
    expect(messageActions(message('foreign', { author: { ...user, id: 'peer' } }), active, user, { ...server, translate: true }, () => true, 0)).toMatchObject({
      forward: false, translate: false, quote: false, link: false, edit: false, react: false,
    })
  }
  expect(hasRoomRestrictions({}, { abacRequiredAttributes: ['level'] })).toBe(true)
  expect(hasRoomRestrictions({ abacAttributes: [] })).toBe(false)
})
