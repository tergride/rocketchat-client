import { expect, test, vi } from 'vitest'
import { RoleBadges } from '../src/app/rooms/role-badges'
import { decodeEvent } from '../src/rocket/realtime'
import { RoleDirectory } from '../src/rocket/role-directory'

test('public badges use described roles only and do not cache mandatory 2FA decisions', async () => {
  const roles = [
    { _id: 'admin', scope: 'Users', description: 'Support' },
    { _id: 'bot', scope: 'Users', description: '' },
    { _id: 'owner', scope: 'Subscriptions', description: 'Owner' },
    { _id: 'custom', scope: 'Subscriptions', description: 'Release coordinator' },
  ]
  const get = vi.fn(async (path: string) => path === 'roles.list' ? { roles } :
    { users: [{ _id: 'author', roles: ['owner', 'admin', 'bot', 'stranger'] }] })
  const directory = new RoleDirectory({ get })
  await directory.read()
  const labels = new RoleBadges(directory)
  labels.show(true)
  expect(get.mock.calls.map(args => args[0])).toEqual(['roles.list'])
  labels.subscription(true)
  await vi.waitFor(() => expect(labels.labels('author', ['owner', 'custom'])).toEqual(['owner', 'Release coordinator', 'Support']))
  expect(get.mock.calls.map(args => args[0])).toEqual(['roles.list', 'roles.getUsersInPublicRoles'])
  labels.membership('author', 'admin', false)
  labels.membership('other', 'bot', true)
  expect(labels.labels('author', [])).toEqual([])
  expect(labels.labels('other', [])).toEqual([])
  labels.membership('other', 'admin', true)
  expect(labels.labels('other', ['missing'])).toEqual(['Support'])
  await directory.read()
  expect(get.mock.calls.at(-1)).toEqual(['roles.list'])
  labels.show(false)
  expect(labels.labels('other', [])).toEqual([])
})

test('badge lookup falls back without DDP and refreshes once on late subscription, unless disabled', async () => {
  vi.useFakeTimers()
  try {
    const badges = vi.fn(async () => ({
      global: new Map<string, string>(), room: new Map<string, string>(), users: new Map<string, string[]>(),
    }))
    const labels = new RoleBadges({ badges })
    labels.show(true)
    await vi.advanceTimersByTimeAsync(2600)
    expect(badges.mock.calls).toEqual([[false]])
    labels.subscription(true)
    labels.subscription(true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(badges.mock.calls).toEqual([[false], [true]])
    labels.show(false)
    labels.subscription(false)
    labels.show(true)
    labels.show(false)
    await vi.advanceTimersByTimeAsync(3000)
    expect(badges).toHaveBeenCalledTimes(2)
  } finally { vi.useRealTimers() }
})

test('another person changing a badge cannot grant the current user a role', () => {
  const event = (id: string, scope?: string) => decodeEvent({ collection: 'stream-notify-logged', fields: {
    eventName: 'roles-change', args: [{ _id: 'admin', type: 'added', u: { _id: id }, ...(scope && { scope }) }],
  } }, 'current', 'room')
  expect(event('other')).toEqual({ kind: 'badge', user: 'other', role: 'admin', grant: true })
  expect(event('current')).toEqual({ kind: 'membership', role: 'admin', grant: true })
  expect(event('other', 'room')).toEqual({ kind: 'roles', rid: 'room' })
})
