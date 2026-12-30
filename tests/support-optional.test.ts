import { expect, test } from 'vitest'
import { supportSections } from '../src/domain/support/access'
import { conversationRights } from '../src/domain/support/service'
import { conversation } from '../src/rocket/support/service'

test('keeps the normal queue and reports without offering licensed tools', () => {
  const keys = supportSections(() => true)
  expect(keys).toEqual(expect.arrayContaining(['contacts', 'workload', 'dashboard', 'staff', 'departments', 'hours']))
  expect(keys).not.toContain('levels')
  expect(supportSections(key => key === 'manage-livechat-units' || key === 'view-canned-responses')).toEqual([])
})

test('drops service credentials and checks other-agent rights separately', () => {
  const room = conversation({ _id: 'room', t: 'l', open: true, servedBy: { _id: 'agent' }, lastMessage: { token: 'exclude-me' } })
  expect(JSON.stringify(room)).not.toContain('exclude-me')
  const allow = (right: string) => ['view-l-room', 'close-livechat-room'].includes(right)
  expect(conversationRights(room, 'agent', allow, true).close).toBe(true)
  expect(conversationRights(room, 'other', allow, true).close).toBe(false)
  expect(conversationRights({ ...room, open: false }, 'agent', () => true, true).close).toBe(false)
})
