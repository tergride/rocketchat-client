import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import type { StreamEvent } from '../domain/model'
import { android, notificationText } from '../domain/settings'
import { desktopLocked } from './device'
import type { Workspace } from './workspace'

interface Destination { key: string; rid: string; id: string }
const targets = new Map<number, Destination & { ticket?: string }>()
const seen = new Map<string, number>()

function nextId() {
  let id: number
  do { id = crypto.getRandomValues(new Uint32Array(1))[0]! & 0x7fffffff }
  while (id < 2 || targets.has(id))
  return id
}

export function reserveNotice(key: string, rid: string, id: string, now = Date.now()) {
  const token = JSON.stringify([key, rid, id])
  for (const [other, until] of seen) if (until <= now) seen.delete(other)
  if (seen.has(token)) return false
  seen.set(token, now + 15 * 60_000)
  if (seen.size > 1000) seen.delete(seen.keys().next().value!)
  return true
}

export async function notificationPermission(request: boolean) {
  if (!isTauri()) return false
  const plugin = await import('@tauri-apps/plugin-notification')
  if (await plugin.isPermissionGranted()) return true
  return request && await plugin.requestPermission() === 'granted'
}

async function focusDesktop() {
  const win = (await import('@tauri-apps/api/window')).getCurrentWindow()
  await win.show()
  if (await win.isMinimized()) await win.unminimize()
  await win.setFocus()
}

export async function listenNotifications(lookup: (key: string) => Workspace | undefined, open: (target: Destination) => void) {
  if (!isTauri()) return
  async function tap(id: number, ticket?: string) {
    const active = targets.get(id)
    if (android && (!ticket || typeof ticket !== 'string' || ticket.length > 4096)) return
    const target = ticket && active?.ticket !== ticket
      ? await lookup(ticket.split('.', 1)[0]!)?.disk?.noticeDestination(id, ticket)
      : active
    if (!target || !lookup(target.key)?.settings.notifications) return
    if (target === active) targets.delete(id)
    if (!android) void focusDesktop().catch(() => undefined)
    open(target)
  }
  if (android) {
    const channel = new Channel<{ id: number; ticket?: string }>()
    channel.onmessage = event => { void tap(event.id, event.ticket) }
    await invoke('device_watch_notices', { channel })
    return
  }
  const plugin = await import('@tauri-apps/plugin-notification')
  return plugin.onAction(event => {
    const id = event.notification?.id
    if (id !== undefined) void tap(id)
  })
}

type Text = NonNullable<ReturnType<typeof notificationText>>

async function show(ws: Workspace, id: number, normal: Text, onLock: Text | null, ticket?: string) {
  const silent = !ws.settings.sound
  if (android) {
    await invoke('device_notify', {
      notice: { account: ws.key, id, ticket, ...normal, publicTitle: onLock?.title, publicBody: onLock?.body, silent },
    })
  } else {
    const plugin = await import('@tauri-apps/plugin-notification')
    const text = ws.settings.locked !== 'same' && await desktopLocked() ? onLock : normal
    if (text && !ws.closedSession) plugin.sendNotification({ id, ...text, silent })
  }
}

export async function testNotification(ws: Workspace) {
  const text = { title: 'Rocket.Chat Client', body: 'Проверка уведомлений на этом устройстве' }
  await show(ws, nextId(), text, ws.settings.locked === 'hidden' ? null : text)
}

export async function notify(ws: Workspace, event: Extract<StreamEvent, { kind: 'notification' }>) {
  const allowed = () => !ws.closedSession && ws.settings.notifications && ws.user.status !== 'busy' && ws.findRoom(event.rid)?.muted === false
  if (!isTauri() || !event.id || !event.rid || !allowed() || !await notificationPermission(false)) return
  const room = ws.findRoom(event.rid)
  if (!room || !allowed()) return
  if (!reserveNotice(ws.key, room.id, event.id)) return
  const text = (locked: boolean) => notificationText(ws.settings, room.title, event.sender, room.encrypted ? '' : event.text, locked)
  const id = nextId()
  const ticket = android ? await ws.disk?.noticeTicket(id, room.id, event.id).catch(() => undefined) ?? crypto.randomUUID() : undefined
  if (!allowed()) return
  targets.set(id, { key: ws.key, rid: room.id, id: event.id, ticket })
  if (targets.size > 200) targets.delete(targets.keys().next().value!)
  try { await show(ws, id, text(false)!, text(true), ticket) }
  catch { targets.delete(id) }
}

export async function clearNotifications(key: string) {
  for (const token of seen.keys()) if (JSON.parse(token)[0] === key) seen.delete(token)
  const ids = [...targets].filter(([, target]) => target.key === key).map(([id]) => ({ id }))
  for (const { id } of ids) targets.delete(id)
  if (key === 'demo' || !isTauri()) return
  if (android) await invoke('device_clear_notices', { account: key })
  else if (ids.length) await (await import('@tauri-apps/plugin-notification')).removeActive(ids)
}
