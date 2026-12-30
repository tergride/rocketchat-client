import { messageUrl } from '../../domain/urls'
import { shallowReactive } from 'vue'
import { ClientError } from '../../domain/errors'
import { mayDeleteMessage, messageActions } from '../../domain/permissions'
import { localSearch, parseSearch } from '../../domain/search'
import { sharedMentions } from '../../domain/mentions'
import type { Attachment, Collection, Message, ThreadFilter } from '../../domain/model'
import type { Workspace } from '../sessions/workspace'

type Session = Pick<Workspace, 'state' | 'client' | 'room' | 'user' | 'server' | 'online' | 'closedSession' |
  'feeds' | 'findRoom' | 'fetchMessage' | 'management' | 'composition' | 'navigate'>

interface MessageEvents {
  accept(message: Message): void
  deleted(rid: string, id: string): Promise<void>
  refreshSettings(): Promise<void>
}

export class MessageActions {
  private readonly changingFollows = shallowReactive(new Set<string>())

  constructor(private readonly session: Session, private readonly events: MessageEvents) {}

  async list(kind: Exclude<Collection, 'members' | 'files'>, filter: ThreadFilter, query: string, offset: number, publicSearch = false) {
    const { current } = this.session.state
    const secure = !!this.session.room?.encrypted
    const onDevice = secure && kind === 'search' && !publicSearch
    if (kind !== 'mentions' && kind !== 'search' && secure && this.session.room?.keyState !== 'ready') throw new ClientError('denied', 'errors.unlockRoom')
    if (this.session.online && !onDevice) {
      const data = await this.session.client.list(current, kind, filter, secure && kind === 'threads' ? '' : query, offset)
      if (current === this.session.state.current) await this.session.feeds.apply(current, { updated: data.messages, deleted: [] })
      return data
    }
    const criteria = parseSearch(kind === 'search' ? query : '')
    const search = localSearch(criteria, this.session.user, onDevice)
    const matches = (m: Message) => Boolean(kind === 'search' ? search(m)
      : kind === 'mentions' ? m.mentioned : kind === 'starred' ? m.starred : kind === 'pinned' ? m.pinned
        : m.replies && (filter === 'all' || (filter === 'following' ? m.following : this.session.room?.threadUnread.includes(m.id))))
    await this.session.feeds.includeCached(current, matches)
    const messages = this.session.feeds.get(current).filter(matches)
    if (kind === 'mentions' || kind === 'search' && !criteria.ascending) messages.reverse()
    if (kind === 'search') {
      const page = messages.slice(offset, offset + 50)
      return { messages: page, more: offset + page.length < messages.length, count: page.length }
    }
    return { messages, more: false, count: messages.length }
  }

  canRemoveFile(rid: string, file: Attachment) {
    const { user, client, server, management } = this.session
    const room = this.session.findRoom(rid)
    return !!(file.id && client.removeFile && room && !room.archived && !room.silenced &&
      mayDeleteMessage(file.uploader?.id, file.uploadedAt, user, server,
        (name, fallback) => management.allowed(name, room, fallback), client.serverTime?.() ?? Date.now()))
  }

  async removeFile(rid: string, file: Attachment) {
    const { client } = this.session
    if (!client.removeFile || !file.id || !this.canRemoveFile(rid, file)) throw new ClientError('denied')
    const id = await client.removeFile(rid, file.id)
    await this.events.deleted(rid, id)
  }

  allowed(message: Message) {
    const { management, server, client, user } = this.session
    const room = this.session.findRoom(message.rid)
    return messageActions(message, room, user, server, (name, fallback) => management.allowed(name, room, fallback),
      client.serverTime?.() ?? Date.now())
  }

  async replyDirect(message: Message, active: () => boolean) {
    const session = this.session
    const source = session.findRoom(message.rid)
    if (!source || source.type === 'l' || source.type === 'd' || !this.allowed(message).forward) throw new ClientError('denied')
    let rid = session.state.rooms.find(room => room.type === 'd' && !room.directMembers && room.peerId === message.author.id)?.id
    if (!rid && !session.management.allowed('create-d', undefined, true)) throw new ClientError('denied')
    rid ??= await session.client.direct(message.author.username)
    if (session.closedSession || !active() || session.state.current !== message.rid) return
    await session.composition.addReply(rid, message)
    if (!session.closedSession && active() && session.state.current === message.rid) await session.navigate(rid)
  }

  async forward(message: Message, rid: string, id: string) {
    const { client, server } = this.session
    const room = this.session.findRoom(message.rid)
    const target = this.session.findRoom(rid)
    if (!room || !this.allowed(message).forward || !target || target.type === 'l' || target.readOnly || target.archived || target.encrypted ||
      target.abac || target.blocked || target.blocker || this.session.closedSession || !this.session.online) throw new ClientError('denied')
    // Rocket.Chat forwards a reference. Never download or re-upload the original attachment.
    const text = '[ ](' + messageUrl(server.url, room, message.id) + ')'
    const sent = await client.send({ id, rid, text, created: Date.now(), attempts: 0, status: 'sending' })
    if (!this.session.closedSession) this.events.accept(sent)
  }

  async remove(message: Message) {
    if (!this.allowed(message).remove) throw new ClientError('denied')
    await this.session.client.remove(message.rid, message.id)
    await this.events.deleted(message.rid, message.id)
  }

  async edit(message: Message, text: string) {
    if (this.session.server.readOnly) throw new ClientError('denied', 'errors.workspaceReadOnly')
    if (!this.allowed(message).edit) throw new ClientError('denied')
    if (!text.trim()) throw new ClientError('invalid', 'errors.emptyText')
    if (message.encrypted && (!message.unlocked || message.attachments.length)) throw new ClientError('denied')
    const share = message.encrypted && !!sharedMentions(text, this.session.server.encryption)
    if (share) await this.events.refreshSettings()
    if (this.session.closedSession || !this.allowed(message).edit) throw new ClientError('denied')
    this.events.accept(await this.session.client.edit(message.rid, message.id, text.trim(), message.encrypted, share))
  }

  async react(message: Message, code: string) {
    if (!this.allowed(message).react) throw new ClientError('denied')
    const own = message.reactions.find(r => r.code === code)?.usernames.includes(this.session.user.username)
    await this.session.client.react(message.id, code, !own)
    await this.session.fetchMessage(message.id, message.rid)
  }

  canChangeFollow(root: Message) {
    // Rocket.Chat adds the author back to the followers when it saves a reply.
    return this.session.online && !this.changingFollows.has(root.id) && !this.session.state.queue.some(item =>
      item.rid === root.rid && item.thread === root.id && (item.status === 'waiting' || item.status === 'sending'))
  }

  async flag(message: Message, kind: 'pin' | 'star' | 'follow') {
    if (kind !== 'follow' && !this.allowed(message)[kind]) throw new ClientError('denied')
    if (kind === 'follow') {
      if (!this.canChangeFollow(message)) return
      this.changingFollows.add(message.id)
    }
    const set = !(kind === 'pin' ? message.pinned : kind === 'star' ? message.starred : message.following)
    try {
      await this.session.client.flag(message.id, kind, set)
      await this.session.fetchMessage(message.id, message.rid)
    } finally { if (kind === 'follow') this.changingFollows.delete(message.id) }
  }
}
