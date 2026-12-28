import { shallowReactive } from 'vue'
import { ClientError } from '../../domain/errors'
import { matchesSearch } from '../../domain/history'
import { sharedMentions } from '../../domain/mentions'
import type { Collection, Message, ThreadFilter } from '../../domain/model'
import type { Workspace } from '../sessions/workspace'

type Session = Pick<Workspace, 'state' | 'client' | 'room' | 'user' | 'server' | 'online' | 'closedSession' |
  'feeds' | 'findRoom' | 'fetchMessage'>

interface MessageEvents {
  accept(message: Message): void
  deleted(rid: string, id: string): Promise<void>
  refreshSettings(): Promise<void>
}

export class MessageActions {
  private readonly changingFollows = shallowReactive(new Set<string>())

  constructor(private readonly session: Session, private readonly events: MessageEvents) {}

  async list(kind: Exclude<Collection, 'members' | 'files'>, filter: ThreadFilter, query: string, offset: number) {
    const { current } = this.session.state
    if (this.session.room?.encrypted && kind === 'search') throw new ClientError('denied', 'errors.noEncryptedSearch')
    if (this.session.room?.encrypted && this.session.room.keyState !== 'ready') throw new ClientError('denied', 'errors.unlockRoom')
    if (this.session.online) {
      const data = await this.session.client.list(current, kind, filter, query, offset)
      if (current === this.session.state.current) await this.session.feeds.apply(current, { updated: data.messages, deleted: [] })
      return data
    }
    const search = matchesSearch(query)
    const matches = (m: Message) => Boolean(kind === 'search' ? search(m)
      : kind === 'starred' ? m.starred : kind === 'pinned' ? m.pinned
        : m.replies && (filter === 'all' || (filter === 'following' ? m.following : this.session.room?.threadUnread.includes(m.id))))
    await this.session.feeds.includeCached(current, matches)
    const messages = this.session.feeds.get(current).filter(matches)
    if (kind === 'search') messages.reverse()
    return { messages, more: false, count: messages.length }
  }

  async remove(message: Message) {
    await this.session.client.remove(message.rid, message.id)
    await this.events.deleted(message.rid, message.id)
  }

  async edit(message: Message, text: string) {
    if (this.session.server.readOnly) throw new ClientError('denied', 'errors.workspaceReadOnly')
    if (!text.trim()) throw new ClientError('invalid', 'errors.emptyText')
    if (message.encrypted && (!message.unlocked || message.attachments.length)) throw new ClientError('denied')
    const share = message.encrypted && !!sharedMentions(text, this.session.server.encryption)
    if (share) await this.events.refreshSettings()
    if (this.session.closedSession || !this.session.findRoom(message.rid) || this.session.server.readOnly) throw new ClientError('denied')
    this.events.accept(await this.session.client.edit(message.rid, message.id, text.trim(), message.encrypted, share))
  }

  async react(message: Message, code: string) {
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
