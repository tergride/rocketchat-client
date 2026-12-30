import type { ContactsApi } from './contacts'
import type { OperationsApi } from './operations'
import type { ReportsApi } from './reports'
import type { WidgetApi } from './widget'
import type { StaffApi } from './staff'
import type { Results } from '../results'
import type { Message } from '../model'

export interface Conversation {
  rid: string
  title: string
  visitor: string
  contact: string
  time: number
  source: string
  department: string
  agent: string
  agentName: string
  waiting: boolean
  held: boolean
  open: boolean
  inquiry?: string
  preview: string
  fields: Record<string, string>
  topic: string
  tags: string[]
  transcript?: { email: string; subject: string }
}

export interface Visitor {
  multipleEmails: boolean
  multiplePhones: boolean
  id: string
  name: string
  email: string
  phone: string
  fields: Record<string, string>
}

export type Destination = { id: string; name: string; username?: string; available?: boolean }
export type Routing = { userId: string; departmentId?: never } | { departmentId: string; userId?: never }
export type Transfer = { time: number; from: string; to: string; comment: string; queued: boolean }
export type Scope = 'queue' | 'mine' | 'all'
export interface FinishRequest {
  comment: string
  tags: string[]
  transcript?: { email: string; subject: string } | false
}
export type CleanupScope = { kind: 'all' } | { kind: 'departments'; ids: string[] }
export interface ConversationOptions {
  createdAt?: { start?: string; end?: string }
  closedAt?: { start?: string; end?: string }
  agents?: string[]
  customFields?: Record<string, string>
}
export type ConversationFilter = ConversationOptions & { scope: Scope; supervise?: boolean; closed: boolean; query: string; department: string }

export interface SupportApi {
  readonly contacts: ContactsApi
  readonly operations: OperationsApi
  readonly reports: ReportsApi
  readonly widget: WidgetApi
  readonly staff: StaffApi
  channels(): Promise<string[]>
  pending(): Promise<number>
  list(filter: ConversationFilter, offset: number): Promise<Results<Conversation>>
  details(rid: string): Promise<Conversation>
  visitor(id: string): Promise<Visitor>
  history(rid: string, search: string, offset: number): Promise<Results<Message>>
  transfers(rid: string, offset: number): Promise<Results<Transfer>>
  availability(enabled?: boolean): Promise<boolean>
  take(inquiryId: string, recipient?: string): Promise<void>
  removeClosed(roomId: string): Promise<void>
  clearClosed(scope: CleanupScope): Promise<number>
  join(roomId: string): Promise<void>
  edit(room: Conversation, visitor: Visitor, original: Visitor): Promise<void>
  destinations(department: boolean, query: string, offset: number, onlyAvailable?: boolean): Promise<Results<Destination>>
  transfer(roomId: string, target: Routing, comment: string): Promise<void>
  requeue(roomId: string): Promise<void>
  transcript(rid: string, request?: { email: string; subject: string }): Promise<void>
  close(rid: string, request: FinishRequest): Promise<void>
}

export function conversationRights(room: Conversation, userId: string, allowed: (permission: string) => boolean, agent: boolean) {
  const owns = room.agent === userId
  const active = room.open && !room.inquiry && allowed('view-l-room')
  return {
    remove: !room.open && !room.inquiry && allowed('remove-closed-livechat-room'),
    assign: !!room.inquiry && allowed('view-l-room') && allowed('view-livechat-manager'),
    take: !!room.inquiry && agent && allowed('view-l-room'),
    edit: active && (owns || allowed('save-others-livechat-room-info')),
    transfer: active && !room.held && allowed('transfer-livechat-guest'),
    requeue: active && !room.held && !!room.agent && (owns || allowed('transfer-livechat-guest')),
    transcript: active && allowed('send-omnichannel-chat-transcript'),
    close: active && allowed('close-livechat-room') && (owns || allowed('close-others-livechat-room')),
  }
}
