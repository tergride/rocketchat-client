import type { Message, Room, Server, User } from './model'

export interface MessageRules {
  edit: boolean
  remove: boolean
  pin: boolean
  star: boolean
  editMinutes: number
  deleteMinutes: number
  upload: boolean
  direct: boolean
  audio: boolean
  video: boolean
  allow: string[]
  deny: string[]
}

export interface Permission {
  id: string
  roles: string[]
  group?: string
  setting: boolean
  removed?: boolean
}

export function hasPermission(table: ReadonlyMap<string, Permission>, action: string, user: User, room?: Room, fallback = false) {
  const roles = table.get(action)?.roles
  if (!roles) return fallback
  return roles.some(role => user.roles?.includes(role) || room?.roles?.includes(role))
}

export function effectiveReadOnly(room: Room, canPost: boolean) {
  return !!(room.federated || room.abac || room.federation?.blocked || room.silenced || room.blocked || room.blocker || room.restricted && !room.exempt && !canPost)
}

export function uploadsAllowed(room: Room | undefined, rules?: MessageRules) {
  return !!room && rules?.upload !== false && (room.type !== 'd' || rules?.direct !== false)
}

export function fileAllowed(room: Room, type: string, rules?: MessageRules) {
  if (!uploadsAllowed(room, rules)) return false
  if (!rules) return true
  const mime = type.toLowerCase().split(';')[0]?.trim() || 'application/octet-stream'
  const matches = (entry: string) => entry === mime || entry === '*/*' || entry.endsWith('/*') && mime.startsWith(entry.slice(0, -1))
  return !rules.deny.some(matches) && (!rules.allow.length || rules.allow.some(matches))
}

export function mayDeleteMessage(author: string | undefined, timestamp: number | undefined, user: User, server: Server,
  has: (permission: string, fallback?: boolean) => boolean, now: number) {
  if (has('force-delete-message')) return true
  const limit = server.messageRules?.deleteMinutes
  const within = !limit || limit < 0 || has('bypass-time-limit-edit-and-delete') || !!timestamp && now - timestamp < limit * 60000
  return server.messageRules?.remove !== false && within &&
    (has('delete-message') || author === user.id && has('delete-own-message', true))
}

export function readReceiptsEnabled(room: Room | undefined, server: Server) {
  return !!room && !!server.receipts && !room.federated
}

export function messageActions(message: Message, room: Room | undefined, user: User, server: Server,
  has: (permission: string, fallback?: boolean) => boolean, now: number) {
  const own = message.author.id === user.id
  const rules = server.messageRules
  const active = !!room && !room.federated && !room.abac && !message.private && !room.archived && !room.silenced && !message.system
  const unlocked = !message.encrypted || !!message.unlocked
  const bypass = has('bypass-time-limit-edit-and-delete')
  const within = (limit?: number) => !limit || limit < 0 || bypass || now - message.time < limit * 60000
  const mayEdit = has('edit-message') || own && rules?.edit !== false
  const mayDelete = mayDeleteMessage(message.author.id, message.time, user, server, has, now)
  return {
    edit: active && !room.federation?.blocked && !server.readOnly && unlocked && !!message.text && mayEdit && within(rules?.editMinutes) &&
      !(message.encrypted && (!own || message.attachments.length)),
    remove: active && mayDelete,
    pin: active && room.type !== 'l' && unlocked && rules?.pin !== false && has('pin-message', true),
    star: unlocked && !message.private && rules?.star !== false,
    react: active && unlocked && !room.federation?.blocked && (!room.readOnly || !!room.reactWhenReadOnly),
    link: !message.private && !message.encrypted && !room?.abac,
    forward: !!room && !message.encrypted && !message.private && !message.system && !room.abac && !server.readOnly,
    report: !own && !message.private && !message.system && !message.encrypted,
    translate: !own && !message.private && !message.encrypted && !room?.encrypted && !room?.abac && !room?.federated && !!server.translate && has('auto-translate'),
    receiptIndicator: own && readReceiptsEnabled(room, server) && !message.private,
    receipts: readReceiptsEnabled(room, server) && !!server.receiptDetails && !message.private,
    quote: active && !server.readOnly && unlocked && !room.readOnly && !room.abac,
  }
}
