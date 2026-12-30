import type { Room } from './model'
import type { Permission } from './permissions'
import type { RoomPatch, Retention, RoomOperation, TeamCandidate, TeamMemberChannels, TeamChannelChange, RoomExport } from './room-settings'

export type RoomAlert = 'default' | 'all' | 'mentions' | 'nothing'

export interface RoomNotifications {
  enabled: boolean
  muteGroup: boolean
  unread: boolean
  unreadAlert?: RoomAlert
  mentions: boolean
  desktop: RoomAlert
  mobile: RoomAlert
  email: RoomAlert
  sound: string
}

export interface RoomInfo {
  abac?: boolean
  name?: string
  hasCode?: boolean
  isDefault?: boolean
  retention?: Retention
  description: string
  announcement: string
  topic: string
  created: number
  creator: string
  ownerId: string
  messages?: number
  readOnly: boolean
  broadcast: boolean
  team: string
  parent: string
}

export interface RoomPrune {
  oldest: number
  latest: number
  users: string[]
  inclusive: boolean
  excludePinned: boolean
  filesOnly: boolean
  ignoreThreads: boolean
  ignoreDiscussion: boolean
}

export interface RoomSound { id: string; name: string; path: string }
export type RoomRoles = Map<string, string[]>

export interface PublicRoleLabels {
  global: Map<string, string>
  room: Map<string, string>
  users: Map<string, string[]>
}
export interface RoomApi {
  badges(refresh: boolean): Promise<PublicRoleLabels>
  info(rid: string): Promise<RoomInfo>
  restore(rid: string): Promise<void>
  edit(room: Room, patch: RoomPatch): Promise<void>
  operate(room: Room, operation: RoomOperation, channels: string[]): Promise<void>
  memberChannels(team: Room, userId: string, deleting: boolean, offset: number): Promise<TeamMemberChannels>
  teamCandidates(name: string): Promise<TeamCandidate[]>
  teamChannel(teamId: string, change: TeamChannelChange): Promise<void>
  exportHistory(rid: string, request: RoomExport): Promise<void>
  roles(rid: string): Promise<RoomRoles>
  permissions(): Promise<Map<string, Permission>>
  notifications(rid: string, preferences: RoomNotifications): Promise<void>
  sounds(): Promise<RoomSound[]>
  prune(rid: string, request: RoomPrune): Promise<number>
}

export const pruneLimit = 2000

export function validPrune(request: RoomPrune) {
  return Number.isSafeInteger(request.oldest) && Number.isSafeInteger(request.latest)
    && request.oldest >= 0 && request.oldest < request.latest && request.latest < 8.64e15
    && request.users.length <= 100 && request.users.every(name => !!name && name.length <= 255 && !/[\s,]/u.test(name))
    && [request.inclusive, request.excludePinned, request.filesOnly, request.ignoreThreads, request.ignoreDiscussion]
      .every(option => typeof option === 'boolean')
}

export function visibleUnread(room: { notifications?: RoomNotifications; unread: number; alert: boolean; threadUnread: string[] }) {
  return room.notifications?.unread === false ? 0 : room.unread || room.threadUnread.length || Number(room.alert)
}

export type UnreadBadge = number | '•'

export function combineBadges(first: UnreadBadge, second: UnreadBadge): UnreadBadge {
  if (first === '•') return second || first
  if (second === '•') return first || second
  return first + second
}

export function unreadBadge(rooms: readonly Room[], alerts: boolean): UnreadBadge {
  let total = 0
  let indicator = false
  for (const room of rooms) {
    if (room.muted || room.notifications?.unread === false) continue
    total += room.unread || room.threadUnread.length
    const override = room.notifications?.unreadAlert
    if (!room.alert || override === 'nothing') continue
    if (override === 'all' || (override === 'mentions' ? room.mentions > 0 : alerts)) indicator = true
  }
  return total || (indicator ? '•' : 0)
}
