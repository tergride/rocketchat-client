import type { Room } from './model'

export interface DeliveredNotice {
  notice: number
  rid: string
  id: string
  thread?: string
  observed: boolean
  lastRead: number
}

export type ReadUpdate = { kind: 'room' | 'all' } | { kind: 'thread'; thread: string }
export type ReadState = Pick<Room, 'id' | 'threadUnread' | 'lastRead' | 'alert' | 'unread'>

export function noticeRead(origin: DeliveredNotice, room: ReadState, update?: ReadUpdate) {
  if (origin.rid !== room.id) return false
  if (update?.kind === 'all') return true
  if (update?.kind === 'thread') return origin.thread === update.thread
  if (origin.thread && room.threadUnread.includes(origin.thread)) return false
  if (origin.thread && origin.observed) return true
  if (update?.kind === 'room') return true
  // A notification can race the initial unread event, especially on a newly joined room.
  return origin.lastRead > 0 ? room.lastRead > origin.lastRead : room.lastRead > 0 && !room.alert && !room.unread
}
