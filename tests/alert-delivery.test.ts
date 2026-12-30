import { afterEach, expect, test, vi } from 'vitest'
import { nextTick } from 'vue'
import { Workspace } from '../src/app/sessions/workspace'
import { clearNotifications, listenNotifications, notify } from '../src/app/sessions/notifications'
import { RocketClient } from '../src/rocket/client'
import { accountDefaults, defaults } from '../src/domain/settings'
import { chatDefaults } from '../src/domain/chat-preferences'
import { clearDeviceNotices, sendNotice, watchNotices } from '../src/platform/notices'
import { room, server, user } from './fixtures'

vi.mock('../src/platform/device', async importOriginal => ({
  ...await importOriginal<typeof import('../src/platform/device')>(),
  windows: true, isTauri: () => true, desktopLocked: async () => true,
}))
vi.mock('../src/platform/notices', () => ({
  notificationPermission: async () => true, focusDesktop: async () => undefined,
  sendNotice: vi.fn(async () => {}), clearDeviceNotices: vi.fn(async () => {}), watchNotices: vi.fn(),
}))

const sessions: Workspace[] = []
function session(key: string) {
  vi.stubGlobal('document', { hidden: true })
  const client = new RocketClient(server, { userId: user.id, token: 'test' }, { ...user })
  const ws = new Workspace({
    identity: { key, user: { ...user }, server: { ...server }, preference: 'default' },
    client, settings: { ...accountDefaults(), locked: 'private' }, preferences: defaults(),
    notice: vi.fn(), saved: vi.fn(), notify: vi.fn(), expired: vi.fn(), storageChanged: vi.fn(),
  })
  ws.state.connection = 'live'
  ws.state.rooms = [room('dm', { title: 'Private room', type: 'd', peerId: 'peer' })]
  vi.spyOn(ws.management, 'play').mockResolvedValue(vi.fn())
  sessions.push(ws)
  return ws
}
const sent = vi.mocked(sendNotice)
afterEach(() => {
  for (const ws of sessions.splice(0)) ws.stop()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

test('Windows message activation routes the same server IDs to the right account exactly once and ignores logout', async () => {
  const first = session('one')
  const second = session('two')
  const open = vi.fn()
  await listenNotifications(key => sessions.find(item => item.key === key), open)
  const tap = vi.mocked(watchNotices).mock.calls[0]![0]
  const message = { kind: 'notification', rid: 'dm', id: 'm', sender: 'Peer', text: 'Hello' } as const
  await notify(first, message)
  await notify(second, message)
  expect(sent).toHaveBeenCalledTimes(2)
  const [a] = sent.mock.calls[0]!
  const [b] = sent.mock.calls[1]!
  expect(a.id).not.toBe(b.id)
  await tap(b.id)
  await tap(b.id)
  expect(open).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ key: second.key, rid: 'dm', id: 'm' }))
  expect(clearDeviceNotices).toHaveBeenCalledExactlyOnceWith(second.key, [b.id])
  await clearNotifications(first.key)
  await tap(a.id)
  expect(open).toHaveBeenCalledTimes(1)
  await clearNotifications(second.key)
})

test('cancellation while sending a reminder retracts late delivery, and disabled reminders cannot be reopened', async () => {
  const ws = session('calendar')
  const open = vi.fn()
  await listenNotifications(() => ws, open)
  const tap = vi.mocked(watchNotices).mock.calls[0]![0]
  let delivered!: () => void
  sent.mockImplementationOnce(() => new Promise(resolve => { delivered = resolve }))
  ws.state.reminder = { id: 'event', start: 100 }
  await vi.waitFor(() => expect(sent).toHaveBeenCalledTimes(1))
  const [notice] = sent.mock.calls[0]!
  ws.client.chatPreferences = { ...chatDefaults, notifyCalendarEvents: false }
  ws.account.syncPreferences()
  await nextTick()
  delivered()
  await vi.waitFor(() => expect(clearDeviceNotices).toHaveBeenCalledTimes(2))
  await tap(notice.id)
  expect(open).not.toHaveBeenCalled()
})

test('hidden lock screen content and a busy status suppress native alerts', async () => {
  const ws = session('private')
  ws.settings.locked = 'hidden'
  ws.state.reminder = { id: 'one', start: 10 }
  await vi.waitFor(() => expect(clearDeviceNotices).toHaveBeenCalled())
  ws.settings.locked = 'same'
  ws.user.status = 'busy'
  ws.state.reminder = { id: 'two', start: 20 }
  await nextTick()
  expect(sent).not.toHaveBeenCalled()
})
