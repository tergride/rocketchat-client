import { concealSpoilers } from './spoilers'
import { localSearch, parseSearch } from './search'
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
  const criteria = parseSearch(query)
  const found = messages.filter(localSearch(criteria))
  return criteria.ascending ? found : found.reverse()
}

export const draftKey = (rid: string, thread?: string) => JSON.stringify([rid, thread ?? ''])

export const mirrorReply = (preference: ThreadPreference, replies: number) =>
  preference === 'always' || (preference === 'default' && !replies)

export function syncOrder(rooms: Room[], current: string, lastViews: Record<string, number>) {
  const score = (r: Room) => r.id === current ? 3 : r.mentions || r.unread || r.alert || r.threadUnread.length ? 2 : 1
  return rooms.filter(room => room.id === current || Object.hasOwn(lastViews, room.id))
    .sort((a, b) => score(b) - score(a) || (lastViews[b.id] ?? 0) - (lastViews[a.id] ?? 0))
}

type RoomPreview = Pick<Room, 'lastText' | 'lastAuthor' | 'lastAuthorId' | 'lastIsText'>

export function roomPreview(message?: Message, hidden = false): RoomPreview {
  const result: RoomPreview = { lastText: '', lastAuthor: undefined, lastAuthorId: undefined, lastIsText: false }
  if (hidden || message?.encrypted) return { ...result, lastText: { key: 'common.encrypted' } }
  if (!message) return result
  if (message.system) return { ...result, lastText: { key: message.system } }
  result.lastAuthor = message.author.name
  result.lastAuthorId = message.author.id
  if (message.location) return { ...result, lastText: { key: 'chat.location' } }
  const body = concealSpoilers(message.text).replace(/^(?:\[ *\]\(https?:\/\/[^\s)]*\?msg=[^\s)]+\)\s*)+/i, '')
  const text = body || message.attachments[0]?.name
  result.lastIsText = !!body
  if (!text && (message.quotes?.length || message.text.startsWith('[ ]('))) result.lastText = { key: 'common.quote' }
  else result.lastText = text ? text.replace(/\s+/g, ' ').slice(0, 180)
    : { key: message.removedFiles ? 'common.attachmentRemoved' : 'common.attachment' }
  return result
}

export function preview(message: Message): Room['lastText'] {
  return roomPreview(message).lastText
}

export function federationRestriction(room: Room) {
  switch (room.federation?.blocked) {
    case 'legacy': return 'errors.federationLegacy'
    case 'disabled': return 'errors.federationOff'
    case 'unavailable': return 'errors.federationUnavailable'
  }
  if (room.federated) return 'errors.federationUnavailable'
}

export function canWrite(room: Room, serverReadOnly = false, plainText = false) {
  if (serverReadOnly) return 'errors.serverReadOnly'
  if (room.archived) return 'errors.archived'
  if (room.abacLocked || room.abac) return 'errors.classificationRequired'
  const restriction = federationRestriction(room)
  if (restriction) return restriction
  if (room.readOnly) return 'errors.readOnly'
  if (room.encrypted && room.keyState !== 'ready' && !plainText) return 'errors.needsEncryption'
  return ''
}

export function newId(): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTWXYZabcdefghijkmnopqrstuvwxyz'
  return Array.from(crypto.getRandomValues(new Uint8Array(17)), n => alphabet[n % alphabet.length]).join('')
}
