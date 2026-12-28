import type { Client, Message, Room } from '../../domain/model'
import { countReplies, threadCount } from '../../domain/threads'
import { problem } from '../../domain/errors'

interface Options {
  client: Pick<Client, 'thread'>
  user: string
  room(): Room | undefined
  saved(): void
  expired(): void
}

// Only request counts for rendered roots. Leave capacity for user-initiated thread navigation.
export class ThreadCounts {
  private timer?: ReturnType<typeof setTimeout>
  private readonly pending = new Map<string, Message>()
  private running = false
  private stopped = false

  constructor(private readonly io: Options) {}

  request(root: Message) {
    const room = this.io.room()
    if (!room || this.stopped || room.id !== root.rid || root.replies < 2) return
    const counter = threadCount(room, root.id)
    if (!counter || !counter.since) return
    if (counter.revision === root.updated && counter.checked && Date.now() - counter.checked < 30000) return
    this.pending.set(root.id, root)
    if (!this.running && !this.timer) void this.next()
  }

  private async next() {
    this.timer = undefined
    while (this.pending.size && !this.stopped) {
      const root = this.pending.values().next().value!
      this.pending.delete(root.id)
      const room = this.io.room()
      if (room?.id !== root.rid) continue
      const counter = threadCount(room, root.id)
      if (!counter?.since || counter.revision === root.updated && counter.checked && Date.now() - counter.checked < 30000) continue
      this.running = true
      let delay = 750
      try {
        const page = await this.io.client.thread(root.id, 0)
        const current = this.io.room()
        const badge = current?.id === root.rid && threadCount(current, root.id)
        if (!this.stopped && badge && badge.since === counter.since) {
          Object.assign(badge, countReplies(badge, this.io.user, root.rid, page), {
            checked: Date.now(), revision: root.updated,
          })
          this.io.saved()
        }
      } catch (error) {
        const failure = problem(error)
        if (failure.reason === 'expired') this.io.expired()
        delay = 10000
      } finally {
        this.running = false
        if (!this.stopped) this.timer = setTimeout(() => { void this.next() }, delay)
      }
      break
    }
  }

  stop() {
    this.stopped = true
    clearTimeout(this.timer)
    this.pending.clear()
  }
}
