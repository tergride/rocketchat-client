import type { Message, Room, User } from './model'

export function exportable(room: Room, message: Message) {
  return message.rid === room.id && !message.private && !message.system && (!message.encrypted || !!message.unlocked) &&
    !room.ignored?.includes(message.author.id)
}

export function exportMessages(room: Room, user: User, messages: Message[], selected: Set<string>) {
  const author = (u: User) => ({ _id: u.id, username: u.username, name: u.name })
  return {
    roomId: room.id, roomName: room.title, exportDate: new Date().toISOString(),
    userExport: { id: user.id, username: user.username, name: user.name, roles: user.roles },
    messages: messages.filter(m => selected.has(m.id) && exportable(room, m)).map(m => ({
      _id: m.id, ts: new Date(m.time).toISOString(), u: author(m.author), msg: m.text, _updatedAt: new Date(m.updated).toISOString(),
      tmid: m.thread, replies: m.replies, attachments: m.attachments.map(file => ({ title: file.name, size: file.size, type: file.type })),
    })),
  }
}
