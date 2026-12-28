import { t } from '../i18n'
import type { Attachment, MediaKind, Message, Presence, Room, Server, ThreadPreference, User } from '../domain/model'
import { preview } from '../domain/history'
import { ClientError } from '../domain/errors'

export type Json = Record<string, unknown>
export const object = (value: unknown): Json => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {}
export const string = (value: unknown): string => typeof value === 'string' ? value : ''
export const number = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? value : 0
export const array = (value: unknown): unknown[] => Array.isArray(value) ? value : []
export const strings = (value: unknown) => array(value).map(string).filter(Boolean)
export function required(value: unknown): string {
  const result = string(value)
  if (!result) throw new ClientError('invalid')
  return result
}
export function rows(value: unknown) {
  if (!Array.isArray(value)) throw new ClientError('invalid')
  return value.map(object)
}

export function time(value: unknown): number {
  const raw = object(value).$date ?? value
  const ms = typeof raw === 'string' ? Date.parse(raw) : number(raw)
  return Number.isFinite(ms) && ms > 0 && ms < 8.64e15 ? ms : 0
}

export function preference(value: unknown, fallback: ThreadPreference = 'default'): ThreadPreference {
  return value === 'always' || value === 'never' || value === 'default' ? value : fallback
}

export function decodeServer(url: string, info: Json, settings: Json[]): Server {
  const options = new Map(settings.map(setting => [setting._id, setting.value]))
  const version = required(info.version)
  return {
    url,
    name: string(options.get('Site_Name')) || new URL(url).hostname,
    version,
    build: string(info.fossBuild) || string(object(info.fossBuild).version) || undefined,
    loginForm: options.get('Accounts_ShowFormLogin') !== false,
    ldap: options.get('LDAP_Enable') === true,
    readOnly: options.get('Cloud_Workspace_AirGapped_Restrictions_Remaining_Days') === 0,
    threadDefault: preference(options.get('Accounts_Default_User_Preferences_alsoSendThreadToChannel')),
    maxMessage: number(options.get('Message_MaxAllowedSize')),
    maxFile: number(options.get('FileUpload_MaxFileSize')),
    threads: options.get('Threads_enabled') !== false,
    discussions: options.get('Discussion_enabled') !== false,
    encryption: {
      enabled: options.get('E2E_Enable') === true,
      defaultPrivate: options.get('E2E_Enabled_Default_PrivateRooms') === true,
      forcePrivate: options.get('E2E_Force_Encryption_For_Private_Rooms') === true,
      files: options.get('E2E_Enable_Encrypt_Files') !== false,
      allowUnencrypted: options.get('E2E_Allow_Unencrypted_Messages') === true,
      mentions: options.get('E2E_Enabled_Mentions') === true,
    },
  }
}

export function presence(value: unknown): Presence | undefined {
  if (value === 'online' || value === 'busy' || value === 'away' || value === 'offline') return value
  if (typeof value === 'number') return (['offline', 'online', 'away', 'busy'] as const)[value]
}

export function decodeUser(value: unknown): User {
  const row = object(value)
  const id = required(row._id)
  const username = string(row.username) || id
  return {
    id, username, name: string(row.name) || username, status: presence(row.status),
    statusText: string(row.statusText) || undefined,
  }
}

export function decodeMe(data: Json, server: Server) {
  const prefs = object(object(data.settings).preferences)
  return { user: decodeUser(data), preference: preference(prefs.alsoSendThreadToChannel, server.threadDefault) }
}

export function mediaKind(type: string): MediaKind {
  if (type.startsWith('image/')) return 'image'
  if (type.startsWith('audio/')) return 'audio'
  if (type.startsWith('video/')) return 'video'
  return 'document'
}

export function decodeFile(file: Json, extra: Json = {}): Attachment | undefined {
  const id = string(file._id) || string(extra.fileId)
  const name = string(file.name) || string(extra.title)
  const url = string(extra.title_link) || string(extra.image_url) || string(extra.audio_url)
    || string(extra.video_url) || string(file.url) || string(file.path)
    || (id ? `/file-upload/${encodeURIComponent(id)}/${encodeURIComponent(name || id)}` : '')
  if (!url || !url.startsWith('/') && !id && !extra.title_link_download) return
  const type = string(file.type) || string(extra.image_type) || string(extra.audio_type)
    || string(extra.video_type) || 'application/octet-stream'
  return {
    id: id || undefined, name: name || t('common.attachment'), url, type,
    kind: mediaKind(type),
    size: number(file.size) || number(extra.image_size) || number(extra.audio_size) || number(extra.video_size),
    thumb: string(extra.image_preview) || string(extra.thumb_url) || undefined,
    description: string(extra.description) || string(file.description) || undefined,
    encryption: extra.encryption ? {
      key: object(object(extra.encryption).key), iv: string(object(extra.encryption).iv), hash: string(object(extra.hashes).sha256),
    } : undefined,
  }
}

export function attachments(data: Json) {
  const files = array(data.files).map(object)
  if (!files.length && data.file) files.push(object(data.file))
  const items = array(data.attachments).map(object).filter(item =>
    item.title_link_download || item.image_url || item.video_url || item.audio_url)
  const result: Attachment[] = []
  for (let i = 0; i < Math.max(items.length, files.length); i++) {
    const file = decodeFile(files[i] ?? {}, items[i])
    if (file) result.push(file)
  }
  return result
}

function removedFiles(data: Json): Message['removedFiles'] {
  const removed = array(data.attachments).map(object).filter(entry => entry.type === 'removed-file')
  if (!removed.length) return
  if (removed.some(entry => !string(entry.fileId))) return 'all'
  return removed.map(entry => string(entry.fileId))
}

export function availableFiles(data: Json, removed: Message['removedFiles']) {
  if (removed === 'all') return []
  const list = attachments(data)
  return removed ? list.filter(file => file.id && !removed.includes(file.id)) : list
}

const notices: Record<string, string> = {
  uj: 'events.joined', ul: 'events.left', au: 'events.added',
  ru: 'events.removed', r: 'events.renamed', 'room-changed-topic': 'events.topic',
  'room-changed-description': 'events.description', 'room-changed-announcement': 'events.announcement',
  'message_pinned': 'events.pinned', 'message_removed': 'events.deleted',
  'discussion-created': 'events.discussion', 'room-archived': 'events.archived',
  'room_e2e_enabled': 'events.encrypted', 'room_e2e_disabled': 'events.decrypted',
  'room-unarchived': 'events.restored', 'e2e': 'common.encrypted',
}

export function decodeMessage(value: unknown, userId: string): Message {
  const data = object(value)
  const id = required(data._id)
  const rid = required(data.rid)
  const timestamp = time(data.ts)
  if (!timestamp) throw new ClientError('invalid')
  const author = decodeUser(data.u)
  const type = string(data.t)
  const encrypted = type !== 'rm' && (type === 'e2e' || data.e2e === 'pending' || data.e2e === 'done')
  const removed = type === 'rm' ? 'all' : removedFiles(data)
  const reactions = Object.entries(object(data.reactions)).map(([code, entry]) => ({
    code, usernames: strings(object(entry).usernames),
  })).filter(item => item.usernames.length)
  return {
    id, rid, author, text: encrypted || type === 'rm' ? '' : string(data.msg), time: timestamp,
    updated: time(data._updatedAt) || time(data.editedAt) || timestamp,
    edited: !!data.editedAt, pinned: data.pinned === true, encrypted,
    ciphertext: encrypted ? data.content ?? data.msg : undefined,
    starred: data.starred === true || array(data.starred).some(item => object(item)._id === userId),
    system: type === 'rm' ? 'events.deleted' : encrypted ? undefined : notices[type],
    discussionId: type === 'discussion-created' ? string(data.drid) || undefined : undefined,
    removedFiles: removed, reactions: type === 'rm' ? [] : reactions,
    attachments: encrypted ? [] : availableFiles(data, removed),
    thread: string(data.tmid) || undefined, mirror: data.tshow === true, replies: number(data.tcount),
    replyTime: time(data.tlm) || undefined, following: strings(data.replies).includes(userId),
    participants: strings(data.replies),
  }
}

export function decodeMessages(data: unknown, userId: string, rid?: string) {
  return rows(data).filter(row => !rid || row.rid === rid).map(item => decodeMessage(item, userId))
}

export function decodeRooms(rooms: Json[], subs: Json[], user: User): Room[] {
  const byId = new Map(rooms.map(room => [room._id, room]))
  const result: Room[] = []
  for (const sub of subs) {
    const id = string(sub.rid)
    const room = byId.get(id)
    if (!room || !id || sub.open === false) continue
    const type = sub.t ?? room.t
    if (type !== 'c' && type !== 'p' && type !== 'd') continue
    const peer = strings(room.usernames).find(name => name !== user.username)
    const peers = strings(room.uids).filter(id => id !== user.id)
    const name = string(sub.name) || string(room.name) || peer || user.username
    const title = string(sub.fname) || string(room.fname) || name
    const last = object(room.lastMessage)
    const encrypted = room.encrypted === true || sub.encrypted === true
    let lastText: Room['lastText'] = ''
    if (encrypted || last.t === 'e2e') lastText = { key: 'common.encrypted' }
    else if (last._id && last.ts && object(last.u)._id && last.rid === id) lastText = preview(decodeMessage(last, user.id))
    const roles = strings(sub.roles)
    const writable = roles.some(role => role === 'owner' || role === 'moderator') || strings(room.unmuted).includes(user.username)
    result.push({
      id, type, name, title, peer: type === 'd' ? peer || name : undefined,
      teamId: string(room.teamId) || string(sub.teamId) || undefined,
      teamMain: room.teamMain === true || sub.teamMain === true,
      parentId: string(room.prid) || string(sub.prid) || undefined,
      peerId: type === 'd' && peers.length === 1 ? peers[0] : undefined,
      topic: string(room.topic) || string(room.description) || string(room.announcement),
      encrypted, federated: room.federated === true, favorite: sub.f === true,
      muted: sub.disableNotifications === true || sub.desktopNotifications === 'nothing',
      archived: room.archived === true,
      readOnly: room.ro === true && !writable || strings(room.muted).includes(user.username) || !!sub.blocked || !!sub.blocker,
      unread: number(sub.unread), alert: sub.alert === true, mentions: number(sub.userMentions) + number(sub.groupMentions),
      lastRead: time(sub.ls), lastTime: time(room.lm) || time(last.ts) || time(room.ts),
      lastText, threadUnread: [...new Set(strings(sub.tunread))],
      threadMentions: [...new Set([...strings(sub.tunreadUser), ...strings(sub.tunreadGroup)])],
      members: number(room.usersCount) || strings(room.usernames).length,
    })
  }
  return result.sort((a, b) => b.lastTime - a.lastTime)
}
