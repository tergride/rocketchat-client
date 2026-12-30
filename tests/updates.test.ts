import { afterEach, expect, test, vi } from 'vitest'
import { reactive } from 'vue'
import { version } from '../package.json'
import { applicationUpdates } from '../src/app/updates'
import { defaults } from '../src/domain/settings'
import { preferences } from '../src/storage/preferences'
import { updates } from '../src/platform/updates'

vi.mock('../src/platform/device', () => ({ android: false, isTauri: () => true }))
vi.mock('../src/platform/updates', () => ({
  updates: { current: async () => '1.0.0', check: vi.fn(), install: vi.fn(), release: vi.fn() },
}))
afterEach(() => { vi.resetAllMocks(); vi.useRealTimers() })

test('shows the bundled version until the native app reports its version', async () => {
  const controller = applicationUpdates(reactive(preferences({ autoUpdates: false })), vi.fn())
  expect(controller.state.current).toBe(version)
  const stop = controller.start()
  try {
    await Promise.resolve()
    expect(controller.state.current).toBe('1.0.0')
  } finally { stop?.() }
})

test('changing channels invalidates stale results and a check never installs', async () => {
  const prefs = reactive(defaults())
  let resolve!: (offer: { version: string; installable: boolean }) => void
  const first = new Promise<{ version: string; installable: boolean }>(done => { resolve = done })
  const announce = vi.fn()
  const controller = applicationUpdates(prefs, announce)
  vi.mocked(updates.check).mockReturnValueOnce(first)
    .mockResolvedValueOnce({ version: '1.1.0-beta.2', installable: true })
  const stop = controller.start()
  try {
    expect(updates.check).toHaveBeenCalledWith(false)
    prefs.betaUpdates = true
    await Promise.resolve()
    resolve({ version: '1.0.1', installable: true })
    await first
    expect(controller.state.offer?.version).toBe('1.1.0-beta.2')
    expect(announce).toHaveBeenCalledTimes(1)
    expect(updates.install).not.toHaveBeenCalled()
    vi.mocked(updates.install).mockRejectedValueOnce(new Error())
    await controller.install()
    expect(updates.install).toHaveBeenCalledWith(true, '1.1.0-beta.2')
    expect(controller.state.status).toBe('installFailed')
  } finally { stop?.() }
})

test('opt-out persists, manual releases never start the installer, polling stops on disposal', async () => {
  vi.useFakeTimers()
  const prefs = reactive(preferences({ autoUpdates: false, betaUpdates: 'bad' }))
  expect(prefs.betaUpdates).toBe(false)
  const controller = applicationUpdates(prefs, vi.fn())
  vi.mocked(updates.check).mockResolvedValue({ version: '1.0.2', installable: false })
  const stop = controller.start()
  await vi.advanceTimersByTimeAsync(21600000)
  expect(updates.check).not.toHaveBeenCalled()
  await controller.check()
  await controller.install()
  expect(updates.install).not.toHaveBeenCalled()
  prefs.autoUpdates = true
  await vi.advanceTimersByTimeAsync(21600000)
  expect(updates.check).toHaveBeenCalledTimes(3)
  stop?.()
  await vi.advanceTimersByTimeAsync(21600000)
  expect(updates.check).toHaveBeenCalledTimes(3)
})
