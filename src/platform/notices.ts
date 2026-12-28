import { t } from '../i18n'
import { Channel, invoke, isTauri } from '@tauri-apps/api/core'

export async function notificationPermission(request: boolean) {
  if (!isTauri()) return false
  const plugin = await import('@tauri-apps/plugin-notification')
  if (await plugin.isPermissionGranted()) return true
  return request && await plugin.requestPermission() === 'granted'
}

export async function focusDesktop() {
  const win = (await import('@tauri-apps/api/window')).getCurrentWindow()
  await win.show()
  if (await win.isMinimized()) await win.unminimize()
  await win.setFocus()
}

export function watchNotices(tap: (id: number, ticket?: string) => Promise<void>) {
  const channel = new Channel<{ id: number; ticket?: string }>()
  channel.onmessage = event => { void tap(event.id, event.ticket).catch(() => undefined) }
  return invoke<void>('device_watch_notices', { channel })
}

export function sendNotice(notice: {
  account: string; id: number; ticket?: string; title: string; body: string
  publicTitle?: string; publicBody?: string; silent: boolean
}) {
  return invoke<void>('device_notify', {
    notice: { ...notice, channelName: t(notice.silent ? 'native.silent' : 'settings.messages') },
  })
}

export async function desktopNotices() {
  return import('@tauri-apps/plugin-notification')
}

export function clearDeviceNotices(account: string) {
  return invoke<void>('device_clear_notices', { account })
}
