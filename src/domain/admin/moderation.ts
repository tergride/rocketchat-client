import type { AdminPage } from './console'

export type ReportType = 'posts' | 'profiles'
export type ReportFilter = { query: string; type: ReportType; oldest?: string; latest?: string }
export type ReportGroup = { userId: string; username: string; name: string; time: number; count: number }
export type ReportLine = {
  id: string
  messageId?: string
  author: string
  room: string
  text: string
  encrypted: boolean
  time: number
}
export type Decision = 'dismissPost' | 'dismissPosts' | 'dismissProfile' | 'removePosts' | 'deactivate'
export interface ModerationApi {
  list(filter: ReportFilter, offset: number): Promise<AdminPage<ReportGroup>>
  details(group: ReportGroup, type: ReportType, offset: number, messageId?: string): Promise<AdminPage<ReportLine>>
  act(group: ReportGroup, action: Decision, reason: string, messageId?: string): Promise<void>
}
