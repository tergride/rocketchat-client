import { invoke, isTauri } from '@tauri-apps/api/core'
import { android, network, type Network } from '../domain/settings'

interface DeviceStatus { network: Network; locked: boolean }
let current: Promise<DeviceStatus> | undefined

export async function desktopLocked() {
  if (isTauri() && /Windows/i.test(navigator.userAgent)) {
    const locked = await invoke<boolean | null>('session_locked').catch(() => null)
    if (typeof locked === 'boolean') return locked
  }
  return !document.hasFocus()
}

export function deviceStatus() {
  const fallback = () => ({ network: network(), locked: !document.hasFocus() })
  if (!android || !isTauri()) return Promise.resolve(fallback())
  // A list of attachments coming into view shares a single platform call.
  current ??= invoke<DeviceStatus>('device_status')
    .catch(() => ({ network: 'roaming' as const, locked: true }))
    .finally(() => { current = undefined })
  return current
}
