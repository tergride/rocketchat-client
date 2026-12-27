import type { Message, Outgoing, Room, User } from '../src/domain/model'

export const user: User = { id: 'alice', name: 'Алиса', username: 'alice' }
export function room(id = 'general', fields: Partial<Room> = {}): Room {
  return {
    id, type: 'c', name: id, title: id, topic: '', favorite: false, encrypted: false, readOnly: false,
    archived: false, muted: false, unread: 0, alert: false, mentions: 0, lastRead: 0, lastTime: 0,
    lastText: '', threadUnread: [], members: 2, ...fields,
  }
}

export function message(id = 'hello', fields: Partial<Message> = {}): Message {
  return {
    id, rid: 'general', text: 'Текст из теста', author: user, time: 1000, updated: 1000,
    pinned: false, starred: false, replies: 0, edited: false, encrypted: false,
    reactions: [], attachments: [], ...fields,
  }
}

export function post(id = 'p1', fields: Partial<Outgoing> = {}): Outgoing {
  return { id, rid: 'general', created: 1000, text: 'Сообщение из очереди', attempts: 0, status: 'waiting', ...fields }
}
