import { t } from '../../i18n'
import { isTauri } from '../../platform/device'
import { focusDesktop, watchNotices, sendNotice, desktopNotices, clearDeviceNotices, notificationPermission } from '../../platform/notices'
export { notificationPermission } from '../../platform/notices'
import type { AccountStorage } from '../../storage/database'
import { noticeRead, type DeliveredNotice, type ReadUpdate } from '../../domain/notices'
import type { StreamEvent } from '../../domain/model'
import { notificationVolume } from '../../domain/chat-preferences'
import { notificationText } from '../../domain/settings'
import { android, windows, macos, linux, desktopLocked } from '../../platform/device'
import type { Workspace } from './workspace'

interface Destination { key: string; rid: string; id: string; temporary?: 'calendar' }
type Target = Destination & DeliveredNotice & { ticket?: string }
const targets = new Map<number, Target>()
const limit = 200

function remember(key: string, disk?: AccountStorage) {
  if (!disk || !(windows || android || macos)) return
  const items = [...targets.values()].filter(item => item.key === key && !item.temporary)
    .map(({ notice, rid, id, thread, lastRead, observed }) => ({ notice, rid, id, thread, lastRead, observed }))
  void disk.saveDeliveredNotices(items).catch(() => undefined)
}

export async function restoreNotifications(ws: Workspace) {
  if (!isTauri() || !ws.disk || !(windows || android || macos) || !ws.settings.notifications) return
  const items = await ws.disk.deliveredNotices().catch(() => undefined)
  if (ws.closedSession || !items || !Array.isArray(items)) return
  for (const item of items.slice(-limit)) {
    if (!item || !Number.isSafeInteger(item.notice) || item.notice < 2 || item.notice > 0x7fffffff || targets.has(item.notice) ||
        typeof item.id !== 'string' || typeof item.rid !== 'string' || !Number.isFinite(item.lastRead) ||
        item.thread !== undefined && typeof item.thread !== 'string') continue
    targets.set(item.notice, { ...item, key: ws.key, temporary: undefined })
  }
}

async function dismiss(key: string, ids: number[]) {
  if (!ids.length || !isTauri()) return
  if (android || windows || macos || linux) await clearDeviceNotices(key, ids)
  else await (await desktopNotices()).removeActive(ids.map(id => ({ id })))
}

export function syncNotifications(ws: Workspace, rid?: string, read?: ReadUpdate) {
  if (ws.closedSession || !targets.size) return
  const ids = []
  let changed = false
  for (const [id, target] of targets) {
    if (target.temporary || target.key !== ws.key || rid && rid !== target.rid) continue
    const room = ws.findRoom(target.rid)
    if (!room || noticeRead(target, room, read)) {
      ids.push(id)
      targets.delete(id)
    } else if (target.thread && !target.observed && room.threadUnread.includes(target.thread)) {
      target.observed = true
      changed = true
    }
  }
  if (ids.length || changed) remember(ws.key, ws.disk)
  void dismiss(ws.key, ids).catch(() => undefined)
}

export function notifyNewRoom(ws: Workspace, rid: string) {
  const sound = ws.account.preferences.newRoomNotification
  const active = () => !ws.closedSession && ws.settings.notifications && ws.settings.sound && ws.user.status !== 'busy' &&
    ws.room?.id !== rid && ws.account.preferences.newRoomNotification === sound
  if (!isTauri() || !sound || sound === 'none' || !active()) return
  void ws.management.play(sound, active, notificationVolume(ws.account.preferences)).catch(() => undefined)
}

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

export async function listenNotifications(lookup: (key: string) => Workspace | undefined, open: (target: Destination) => void) {
  if (!isTauri()) return
  async function tap(id: number, ticket?: string, account?: string) {
    if ((macos || linux) && (!account || !/^[0-9a-f]{64}$/.test(account))) return
    if (macos && account && !targets.has(id)) {
      const session = lookup(account)
      if (session) await restoreNotifications(session)
    }
    const active = targets.get(id)
    if ((macos || linux) && active?.key !== account) return
    if (android && (!ticket || typeof ticket !== 'string' || ticket.length > 4096)) return
    const target: Destination & { ticket?: string } | undefined = ticket && active?.ticket !== ticket
      ? await lookup(ticket.split('.', 1)[0]!)?.disk?.noticeDestination(id, ticket)
      : active
    if (!target || !lookup(target.key)?.settings.notifications) return
    if (target.temporary && (!currentAlert(lookup(target.key), target) || android && target.ticket !== ticket)) return
    if (target === active || ticket && active?.key === target.key && active.id === target.id && active.rid === target.rid) {
      targets.delete(id)
      void dismiss(target.key, [id]).catch(() => undefined)
      if (!target.temporary) remember(target.key, lookup(target.key)?.disk)
    }
    if (!android) void focusDesktop().catch(() => undefined)
    open(target)
  }
  if (android || windows || macos || linux) {
    await watchNotices(tap)
    return
  }
  const plugin = await desktopNotices()
  return plugin.onAction(event => {
    const id = event.notification?.id
    if (id !== undefined) void tap(id)
  })
}

type Text = NonNullable<ReturnType<typeof notificationText>>

async function show(ws: Workspace, id: number, normal: Text, onLock: Text | null, ticket?: string, test = false) {
  const rid = targets.get(id)?.rid
  const preference = ws.account.preferences
  const roomSound = rid && ws.findRoom(rid)?.notifications?.sound
  const sound = roomSound && roomSound !== 'default' ? roomSound : preference.newMessageNotification
  const volume = notificationVolume(preference)
  let silent = !ws.settings.sound || sound === 'none' || !volume
  if (android) {
    await sendNotice({ account: ws.key, id, ticket, ...normal, publicTitle: onLock?.title, publicBody: onLock?.body, silent })
  } else {
    const text = ws.settings.locked !== 'same' && await desktopLocked() ? onLock : normal
    if (!text || ws.closedSession || (!test && !targets.has(id))) return
    if (!silent && sound && sound !== 'default') {
      const current = () => (test || targets.has(id)) && !ws.closedSession && ws.settings.sound
      silent = !!await ws.management.play(sound, current, volume).catch(() => undefined)
      if (!current()) return
    }
    if (linux) await sendNotice({ account: ws.key, id, ...text, silent,
      sticky: !test && preference.desktopNotificationRequireInteraction, temporary: !!targets.get(id)?.temporary })
    else if (windows || macos) await sendNotice({ account: ws.key, id, ...text, silent })
    else {
      const plugin = await desktopNotices()
      if (ws.closedSession || !test && !targets.has(id)) return
      plugin.sendNotification({ id, ...text, silent })
    }
  }
  return true
}

function currentAlert(ws: Workspace | undefined, target: Destination) {
  if (!ws || ws.closedSession || ws.identity.required || !ws.settings.notifications || ws.user.status === 'busy') return false
  return target.temporary === 'calendar' && ws.account.preferences.notifyCalendarEvents && ws.state.reminder?.id === target.id
}

export function temporaryNotice(ws: Workspace, kind: 'calendar', id: string, rid = '') {
  if (!isTauri() || !document.hidden && document.hasFocus()) return
  const notice = nextId()
  const origin: Target = { key: ws.key, id, rid, temporary: kind, notice, lastRead: 0, observed: false, ticket: android ? crypto.randomUUID() : undefined }
  if (!currentAlert(ws, origin)) return
  targets.set(notice, origin)
  const text = (locked: boolean) => notificationText(ws.settings, ws.findRoom(rid)?.title ?? '', '', '', locked,
    t('integrations.calendarReminder'))
  const clear = () => {
    if (targets.get(notice) !== origin) return
    targets.delete(notice)
    void dismiss(ws.key, [notice]).catch(() => undefined)
  }
  void (async () => {
    if (!await notificationPermission(false) || targets.get(notice) !== origin || !currentAlert(ws, origin)) return clear()
    if (!await show(ws, notice, text(false)!, text(true), origin.ticket)) return clear()
    if (targets.get(notice) !== origin) await dismiss(ws.key, [notice])
  })().catch(clear)
  return clear
}

export async function testNotification(ws: Workspace) {
  const text = { title: 'Rocket.Chat Client', body: t('settings.testBody') }
  await show(ws, nextId(), text, ws.settings.locked === 'hidden' ? null : text, undefined, true)
}

export async function notify(ws: Workspace, event: Extract<StreamEvent, { kind: 'notification' }>) {
  const allowed = () => {
    const room = ws.findRoom(event.rid)
    const channel = android ? room?.notifications?.mobile : room?.notifications?.desktop
    const fallback = android ? ws.account.preferences.pushNotifications : ws.account.preferences.desktopNotifications
    const level = channel && channel !== 'default' ? channel : fallback
    return !ws.closedSession && ws.settings.notifications && ws.user.status !== 'busy' && room?.muted === false && level !== 'nothing'
  }
  if (!isTauri() || !event.id || !event.rid || !allowed()) return
  const room = ws.findRoom(event.rid)
  if (!room || !reserveNotice(ws.key, room.id, event.id)) return
  const text = (locked: boolean) => notificationText(ws.settings, room.title, event.sender, room.encrypted ? '' : event.text, locked, t('common.newMessage'))
  const id = nextId()
  const origin: Target = {
    key: ws.key, rid: room.id, id: event.id, notice: id, thread: event.thread, lastRead: room.lastRead,
    observed: !!event.thread && room.threadUnread.includes(event.thread),
  }
  targets.set(id, origin)
  const notices = [...targets.values()].filter(target => target.key === ws.key && !target.temporary)
  if (notices.length > limit) {
    const oldest = notices[0]!.notice
    targets.delete(oldest)
    void dismiss(ws.key, [oldest]).catch(() => undefined)
  }
  let shown = false
  try {
    if (!await notificationPermission(false)) return
    if (android) origin.ticket = await ws.disk?.noticeTicket(id, room.id, event.id).catch(() => undefined) ?? crypto.randomUUID()
    if (!allowed() || targets.get(id) !== origin) return
    shown = !!await show(ws, id, text(false)!, text(true), origin.ticket)
    if (shown && targets.get(id) !== origin) await dismiss(ws.key, [id])
  } finally {
    if (!shown && targets.get(id) === origin) targets.delete(id)
    if (!ws.closedSession) remember(ws.key, ws.disk)
  }
}

export async function clearNotifications(key: string, disk?: AccountStorage) {
  for (const token of seen.keys()) if (JSON.parse(token)[0] === key) seen.delete(token)
  const ids = [...targets].filter(([, target]) => target.key === key).map(([id]) => id)
  for (const id of ids) targets.delete(id)
  remember(key, disk)
  if (!isTauri()) return
  if (android || windows || macos || linux) await clearDeviceNotices(key)
  else await dismiss(key, ids)
}
