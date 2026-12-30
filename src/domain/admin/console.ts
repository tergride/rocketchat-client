import type { RoleApi } from './roles'
import type { AdminRooms } from './rooms'
import type { ResourceApi } from './media'
import type { ConnectionApi } from './connections'
import type { HookApi } from './hooks'
import type { ImportApi } from './imports'
import type { SetupApi } from './setup'
import type { Verification } from '../profile'

import type { Results } from '../results'

export type AdminPage<T> = Results<T>

export const metrics = [
  'totalUsers', 'activeUsers', 'totalConnectedUsers', 'activeGuests', 'totalChannels', 'totalPrivateGroups',
  'totalDirect', 'totalDiscussions', 'totalThreads', 'totalMessages', 'uploadsTotal', 'uploadsTotalSize',
] as const
export type Metric = (typeof metrics)[number]
export interface ServerInstance {
  id: string
  address: string
  pid?: number
  local: boolean
  connected: boolean
  heartbeat: number
  created: number
}

export type Statistics = {
  createdAt: number
  installedAt: number
  counts: Partial<Record<Metric, number>>
}

export type UserFilter = 'all' | 'active' | 'pending' | 'deactivated'
export type AdminUser = {
  bio?: string
  nickname?: string
  customFields?: Record<string, string>
  id: string
  name: string
  username: string
  email: string
  verified: boolean
  active: boolean
  federated: boolean
  roles: string[]
  type: string
  lastLogin: number
  required: boolean
  reason: string
}
export type UserFields = Partial<Pick<AdminUser, 'username' | 'name' | 'email' | 'verified' | 'bio' | 'nickname' | 'customFields'>> & {
  password?: string
  temporaryPassword?: { recipient: string; previousEmail?: string }
  requirePasswordChange?: boolean
  sendWelcomeEmail?: boolean
  joinDefaultChannels?: boolean
}
export type UserAction = 'activate' | 'deactivate' | 'logout' | 'delete' | 'resetAvatar' | 'resetTOTP' | 'resetE2EKey' | 'welcome'

export interface Administration {
  readonly setup: SetupApi
  readonly imports: ImportApi
  readonly hooks: HookApi
  readonly connections: ConnectionApi
  readonly media: ResourceApi
  readonly rooms: AdminRooms
  readonly configuration: import('./settings').SettingsApi
  readonly statuses: import('./statuses').PresetApi
  readonly roles: RoleApi
  readonly moderation: import('./moderation').ModerationApi
  instances(): Promise<ServerInstance[]>
  statistics(refresh?: boolean): Promise<Statistics>
  users(search: string, filter: UserFilter, role: string, offset: number): Promise<AdminPage<AdminUser>>
  account(id: string): Promise<AdminUser>
  smtpConfigured(): Promise<boolean>
  inviteByEmail(emails: string[]): Promise<void>
  setAvatar(userId: string, file: File): Promise<void>
  saveUser(id: string, fields: UserFields, verification?: Verification): Promise<void>
  act(user: AdminUser, action: UserAction, verification?: Verification): Promise<void>
}
