import type { Changes, Message, Room, Server, ThreadPreference } from './model'

export function reconcile(current: Message[], changes: Changes, rid: string): Message[] {
  const dropped = new Set(changes.deleted)
  const indexed = new Map(current.filter(m => !dropped.has(m.id) && m.rid === rid).map(m => [m.id, m]))
  for (const message of changes.updated) {
    if (message.rid !== rid || dropped.has(message.id)) continue
    const old = indexed.get(message.id)
    if (!old || message.updated >= old.updated) indexed.set(message.id, message)
  }
  return [...indexed.values()].sort((a, b) => a.time - b.time || a.id.localeCompare(b.id))
}

export const inTimeline = (m: Message) => !m.thread || !!m.mirror

export function attachmentMode(encrypted: boolean, policy: Server['encryption']) {
  if (!encrypted) return 'plain'
  if (!policy?.enabled) return 'blocked'
  if (policy.files) return 'encrypted'
  return policy.files === false && policy.allowUnencrypted === true ? 'plain' : 'blocked'
}

export function offlineSearch(messages: Message[], query: string): Message[] {
  const pattern = query.trim().toLocaleLowerCase()
  if (!pattern) return []
  return messages.filter(m => !m.encrypted && m.text.toLocaleLowerCase().includes(pattern)).reverse()
}

export const draftKey = (rid: string, thread?: string) => JSON.stringify([rid, thread ?? ''])

export const mirrorReply = (preference: ThreadPreference, replies: number) =>
  preference === 'always' || (preference === 'default' && !replies)

export function syncOrder(rooms: Room[], current: string, lastViews: Record<string, number>) {
  const score = (r: Room) => r.id === current ? 3 : r.mentions || r.unread || r.alert || r.threadUnread.length ? 2 : 1
  return rooms.filter(room => room.id === current || Object.hasOwn(lastViews, room.id))
    .sort((a, b) => score(b) - score(a) || (lastViews[b.id] ?? 0) - (lastViews[a.id] ?? 0))
}

export function preview(message: Message) {
  if (message.encrypted) return 'Зашифрованное сообщение'
  return (message.system || message.text || message.attachments[0]?.name || (message.removedFiles ? 'Вложение удалено' : 'Вложение'))
    .replace(/\s+/g, ' ').slice(0, 180)
}

export function canWrite(room: Room, serverReadOnly = false): string {
  if (serverReadOnly) return 'Сервер перевёл рабочее пространство в режим только для чтения.'
  if (room.encrypted && room.keyState !== 'ready') return 'В этой комнате требуется сквозное шифрование. Отправка отключена.'
  if (room.archived) return 'Комната в архиве'
  if (room.readOnly) return 'Только для чтения'
  return ''
}

export function newId(): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTWXYZabcdefghijkmnopqrstuvwxyz'
  return Array.from(crypto.getRandomValues(new Uint8Array(17)), n => alphabet[n % alphabet.length]).join('')
}
