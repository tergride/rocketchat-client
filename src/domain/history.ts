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

export function matchesSearch(query: string) {
  const pattern = query.trim().toLocaleLowerCase()
  return (m: Message) => !!pattern && !m.encrypted && m.text.toLocaleLowerCase().includes(pattern)
}

export function offlineSearch(messages: Message[], query: string): Message[] {
  return messages.filter(matchesSearch(query)).reverse()
}

export const draftKey = (rid: string, thread?: string) => JSON.stringify([rid, thread ?? ''])

export const mirrorReply = (preference: ThreadPreference, replies: number) =>
  preference === 'always' || (preference === 'default' && !replies)

export function syncOrder(rooms: Room[], current: string, lastViews: Record<string, number>) {
  const score = (r: Room) => r.id === current ? 3 : r.mentions || r.unread || r.alert || r.threadUnread.length ? 2 : 1
  return rooms.filter(room => room.id === current || Object.hasOwn(lastViews, room.id))
    .sort((a, b) => score(b) - score(a) || (lastViews[b.id] ?? 0) - (lastViews[a.id] ?? 0))
}

export function preview(message: Message): Room['lastText'] {
  if (message.encrypted) return { key: 'common.encrypted' }
  if (message.system) return { key: message.system }
  const text = message.text || message.attachments[0]?.name
  return text ? text.replace(/\s+/g, ' ').slice(0, 180)
    : { key: message.removedFiles ? 'common.attachmentRemoved' : 'common.attachment' }
}

export function canWrite(room: Room, serverReadOnly = false) {
  if (serverReadOnly) return 'errors.serverReadOnly'
  if (room.encrypted && room.keyState !== 'ready') return 'errors.needsEncryption'
  if (room.archived) return 'errors.archived'
  if (room.readOnly) return 'errors.readOnly'
  return ''
}

export function newId(): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTWXYZabcdefghijkmnopqrstuvwxyz'
  return Array.from(crypto.getRandomValues(new Uint8Array(17)), n => alphabet[n % alphabet.length]).join('')
}
