import type { Room, User } from './model'

export type MemberGroup = 'all' | 'online' | 'roles' | 'banned'
export interface MemberFilter { group: MemberGroup; query: string }
export interface UserDetails extends User {
  bio?: string
  nickname?: string
  email?: string
  created?: number
  fields?: { name: string; value: string }[]
}

export type RoomRole = 'owner' | 'moderator' | 'leader'
export type MemberAction = RoomRole | 'ignore' | 'block' | 'mute' | 'remove' | 'ban' | 'unban' | 'report'
export const inviteDurations = [1, 7, 15, 30, 0]
export const inviteLimits = [1, 5, 10, 25, 50, 100, 0]

export interface MemberApi {
  isMember(roomId: string, userId: string): Promise<boolean>
  details(person: Pick<User, 'id' | 'username'>): Promise<UserDetails>
  perform(room: Room, userId: string, action: MemberAction, enable: boolean, reason?: string, channels?: string[]): Promise<void>
  inviteLink(rid: string, days: number, maxUses: number): Promise<string>
}

export function mutedInRoom(room: Room, username: string) {
  return !!room.silencedUsers?.includes(username) || !!room.restricted && !room.allowedUsers?.includes(username)
}

export function memberActions(room: Room, user: User, target: User, allowed: (permission: string) => boolean, banned = false) {
  const actions: MemberAction[] = []
  if (room.type === 'l' || room.archived || !target.id) return actions
  if (room.federated || room.abac) return user.id === target.id || banned ? actions : ['report'] as MemberAction[]
  if (user.id === target.id) return actions
  if (banned) {
    if (room.type !== 'd' && allowed('ban-user')) actions.push('unban')
    return actions
  }
  if (room.type === 'd') {
    if (!room.directMembers && room.peerId === target.id) actions.push('block')
  } else {
    actions.push('ignore')
    for (const role of ['owner', 'moderator', 'leader'] as const) {
      if (allowed('set-' + role)) actions.push(role)
    }
    if (allowed('mute-user')) actions.push('mute')
    if (room.teamMain ? allowed('edit-team-member') : allowed('remove-user')) actions.push('remove')
    if (allowed('ban-user')) actions.push('ban')
  }
  actions.push('report')
  return actions
}
