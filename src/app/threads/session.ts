import type { Message } from '../../domain/model'
import { ClientError, problem } from '../../domain/errors'
import { markThreadRead } from '../../domain/threads'
import type { Workspace } from '../sessions/workspace'

type Session = Pick<Workspace, 'state' | 'online' | 'server' | 'root' | 'room' | 'messages' | 'fetchMessage' |
  'findRoom' | 'closedSession' | 'client' | 'disk' | 'feeds' | 'error' | 'updateNotices'>

export class ThreadSession {
  private generation = 0
  private readonly readingThreads = new Set<string>()

  constructor(private readonly session: Session) {}

  private get state() { return this.session.state }

  closePanel() {
    this.generation++
    this.state.panel = ''
    this.state.previousPanel = ''
    this.state.thread = ''
    this.state.threadOffset = 0
    this.state.threadOldest = 0
    this.state.threadMore = false
    this.state.threadLoading = false
    this.state.threadReady = false
  }

  backPanel() {
    const previous = this.state.previousPanel
    this.closePanel()
    this.state.panel = previous
  }

  async openThread(message: Message) {
    const id = message.thread || message.id
    if (this.state.current !== message.rid || !this.session.server.threads) return
    if (this.state.panel === 'thread' && this.state.thread === id) return
    const previous = this.state.panel === 'thread' ? this.state.previousPanel : this.state.panel
    this.closePanel()
    this.state.previousPanel = previous
    this.state.panel = 'thread'
    this.state.thread = id
    const generation = this.generation
    if (!this.session.online) {
      this.state.threadLoading = true
      try {
        await this.session.feeds.includeCached(message.rid, item => item.id === id || item.thread === id)
      } catch (error) {
        if (generation === this.generation) this.session.error(error)
      } finally {
        if (generation === this.generation) this.state.threadLoading = false
      }
      return
    }
    if (!this.session.root) await this.session.fetchMessage(id, message.rid)
    if (generation !== this.generation || this.state.thread !== id) return
    await this.moreThread()
  }

  async readThread(id: string) {
    if (!this.session.online || !this.state.threadReady || this.state.thread !== id || this.readingThreads.has(id) || !this.session.room?.threadUnread.includes(id)) return
    const rid = this.session.room.id
    this.readingThreads.add(id)
    const lastReply = this.session.messages.findLast(message => message.thread === id)?.time
    try {
      await this.session.client.readThread(id)
      const room = this.session.findRoom(rid)
      if (room) {
        markThreadRead(room, id, lastReply)
        if (!room.threadUnread.includes(id)) this.session.updateNotices(room.id, { kind: 'thread', thread: id })
        await this.session.disk?.saveRooms(this.state.rooms)
      }
    } catch (error) {
      if (problem(error).reason !== 'unsupported') this.session.error(error, true)
    } finally { this.readingThreads.delete(id) }
  }

  async moreThread() {
    const { thread, current, threadOffset } = this.state
    if (!thread || !this.session.online || this.state.threadLoading) return
    const generation = this.generation
    const active = () => generation === this.generation && !this.session.closedSession
      && this.state.thread === thread && this.state.current === current
    this.state.threadLoading = true
    try {
      const data = await this.session.client.thread(thread, threadOffset)
      if (!active()) return
      if (data.messages.some(message => message.rid !== current || message.thread !== thread)) throw new ClientError('invalid')
      await this.session.feeds.apply(current, { updated: data.messages, deleted: [] })
      if (!active()) return
      this.state.threadOffset = threadOffset + data.messages.length
      if (data.messages.length) this.state.threadOldest = Math.min(...data.messages.map(m => m.time))
      this.state.threadMore = data.more && data.messages.length > 0
      this.state.threadReady = true
    } catch (error) {
      if (active()) this.session.error(error)
    } finally {
      if (active()) this.state.threadLoading = false
    }
  }
}
