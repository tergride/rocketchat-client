import { invoke, isTauri } from '@tauri-apps/api/core'
import { t } from '../i18n'
import type { Network } from '../domain/settings'

export const windows = typeof navigator !== 'undefined' && /Windows NT/i.test(navigator.userAgent)
export const android = typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent)

export function network(): Network {
  if (!android) return 'desktop'
  const connection = (navigator as Navigator & { connection?: { type?: string; roaming?: boolean } }).connection
  if (connection?.type === 'wifi' || connection?.type === 'ethernet') return 'wifi'
  return connection?.type === 'cellular' && connection.roaming === false ? 'cellular' : 'roaming'
}

interface DeviceStatus { network: Network; locked: boolean }
let current: Promise<DeviceStatus> | undefined

export async function desktopLocked() {
  if (isTauri() && !android) {
    const locked = await invoke<boolean | null>('session_locked').catch(() => null)
    if (typeof locked === 'boolean') return locked
  }
  return document.hidden || !document.hasFocus()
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

export { isTauri }

export const device = {
  background: (enable: boolean) => invoke<void>('device_background', {
    enable, channel: t('native.connection'), body: t('native.connected'),
  }),
  trayAvailable: () => invoke<boolean>('tray_available'),
  configureTray(enabled: boolean, unread: number) {
    const count = Math.min(999999, Math.max(0, Math.trunc(unread)))
    const title = count ? 'Rocket.Chat Client · ' + t('native.unread', { count }) : 'Rocket.Chat Client'
    return invoke<void>('configure_tray', {
      enabled, labels: { open: t('native.open'), quit: t('native.quit'), title },
    })
  },
}
