import { invoke, isTauri } from '@tauri-apps/api/core'
import { t } from '../i18n'
import type { Network } from '../domain/settings'
import type { UnreadBadge } from '../domain/room-tools'

export const windows = typeof navigator !== 'undefined' && /Windows NT/i.test(navigator.userAgent)
export const macos = typeof navigator !== 'undefined' && /Macintosh/i.test(navigator.userAgent)
export const android = typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent)

export const linux = !android && typeof navigator !== 'undefined' && /linux/i.test(navigator.userAgent)

export function network(): Network {
  if (!android) return 'desktop'
  const connection = (navigator as Navigator & { connection?: { type?: string; roaming?: boolean } }).connection
  if (connection?.type === 'wifi' || connection?.type === 'ethernet') return 'wifi'
  return connection?.type === 'cellular' && connection.roaming === false ? 'cellular' : 'roaming'
}

export interface DeliveryStatus {
  enabled: boolean
  messagesBlocked: boolean
  silentBlocked: boolean
  service: boolean
  restricted: boolean
}
interface DeviceStatus { network: Network; locked: boolean; delivery?: DeliveryStatus }

export async function deliveryStatus() {
  if (!android || !isTauri()) return
  const result = await invoke<DeviceStatus>('device_status', { diagnostics: true })
  return result.delivery
}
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

// Android WebView expands a fullscreen element only within the activity's current insets.
let bars = Promise.resolve()
export function videoFullscreen(fullscreen: boolean) {
  if (!android || !isTauri()) return
  bars = bars.then(() => invoke<void>('device_video_fullscreen', { fullscreen })).catch(() => undefined)
}

export { isTauri }

export const device = {
  background: (enable: boolean) => invoke<void>('device_background', {
    enable, channel: t('native.connection'), body: t('native.connected'),
  }),
  quit: () => invoke<void>('quit_app'),
  hardwareAcceleration: (enabled?: boolean) => invoke<[boolean, boolean]>('hardware_acceleration', { enabled }),
  trayAvailable: () => invoke<boolean>('tray_available'),
  configureTray(enabled: boolean, unread: UnreadBadge) {
    const hint = unread === '•' ? t('native.activity') : t('native.unread', { count: Math.min(999999, Math.max(0, Math.trunc(unread))) })
    const title = unread ? 'Rocket.Chat Client · ' + hint : 'Rocket.Chat Client'
    return invoke<void>('configure_tray', {
      enabled, labels: { open: t('native.open'), quit: t('native.quit'), title },
    })
  },
}
