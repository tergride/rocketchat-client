import type { Room } from './model'

export interface Retention {
  override: boolean
  enabled: boolean
  maxAge: number
  keepPinned: boolean
  keepThreads: boolean
  filesOnly: boolean
}

export interface RoomPatch {
  name?: string
  description?: string
  announcement?: string
  topic?: string
  avatar?: string
  type?: 'c' | 'p'
  code?: string
  readOnly?: boolean
  reactWhenReadOnly?: boolean
  hidden?: string[]
  retention?: Retention
}
export type RoomOperation = 'archive' | 'unarchive' | 'delete' | 'toTeam' | 'toChannel'
export interface TeamMemberChannel {
  id: string
  title: string
  lastOwner: boolean
  privateRoom: boolean
  offset: number
}

export interface TeamMemberChannels {
  items: TeamMemberChannel[]
  next?: number
}

export interface TeamCandidate {
  id: string
  name: string
  title: string
  abac: boolean
}

export interface TeamLinkReview extends TeamCandidate {
  hidden: boolean
}

export function linkableChannel(room: Room) {
  return (room.type === 'c' || room.type === 'p') && !room.teamId && !room.parentId && !room.archived &&
    !room.federated && !room.abac && !!room.roles?.includes('owner')
}

export type TeamChannelChange = { kind: 'attach'; ids: string[] } | { kind: 'detach'; id: string } | { kind: 'default'; id: string; auto: boolean }
export type RoomExport = { method: 'file'; format: 'html' | 'json'; from: string; to: string } |
  { method: 'email'; ids: string[]; usernames: string[]; addresses: string[]; subject: string }

export function managementRights(room: Room, allow: (name: string, room?: Room) => boolean, team?: Room) {
  const channel = room.type !== 'd' && room.type !== 'l' && !room.federated && !room.abac
  const edit = channel && !room.archived && allow('edit-room', room)
  const child = room.teamId && !room.teamMain
  const operations: RoomOperation[] = []
  if (channel) {
    if (room.archived && allow('unarchive-room', room)) operations.push('unarchive')
    if (!room.archived && !room.teamMain && allow('archive-room', room)) operations.push('archive')
    if (!room.archived && room.teamMain && allow('convert-team', room)) operations.push('toChannel')
    if (edit && !room.teamId && !room.parentId && allow('create-team')) operations.push('toTeam')
    if (room.teamMain ? allow('delete-team', room) : allow('delete-' + room.type, room)) operations.push('delete')
  }
  return {
    operations,
    edit: edit || room.type === 'd' && !room.abac && !room.archived && !room.federated && !room.blocked && !room.blocker,
    avatar: edit && allow('edit-room-avatar', room),
    changeType: edit && !room.parentId && !room.encrypted && !room.encryptionDisabled && !room.abac &&
      (child ? allow(room.type === 'c' ? 'create-team-group' : 'create-team-channel', team) : allow(room.type === 'c' ? 'create-p' : 'create-c')),
    readOnly: edit && !room.broadcast && allow('set-readonly', room),
    react: edit && !room.broadcast && allow('set-react-when-readonly', room),
    retention: edit && allow('edit-room-retention-policy', room),
    export: !room.encrypted && !room.federated && !room.abac && allow('mail-messages', room),
  }
}

export function validEdit(room: Room, rights: ReturnType<typeof managementRights>, patch: RoomPatch) {
  if (!rights.edit || !Object.keys(patch).length) return false
  if (room.federated || room.abac) return false
  if (room.type === 'd') return Object.keys(patch).every(key => key === 'topic')
  if (patch.type && !rights.changeType || patch.avatar !== undefined && !rights.avatar ||
    patch.readOnly !== undefined && !rights.readOnly || patch.reactWhenReadOnly !== undefined && !rights.react ||
    patch.code !== undefined && room.type !== 'c' || patch.name !== undefined && !patch.name.trim()) return false
  const rule = patch.retention
  if (rule && (!rights.retention || rule.override && rule.enabled && (!Number.isSafeInteger(rule.maxAge) || rule.maxAge < 1))) return false
  return true
}
