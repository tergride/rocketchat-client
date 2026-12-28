import { shallowReactive } from 'vue'
import { inTimeline, preview, reconcile, syncOrder } from '../../domain/history'
import type { Changes, Client, HistoryQuery, HistoryRange, Message, Room } from '../../domain/model'
import type { AccountStorage, HistoryKey, ReadingPosition, RoomSync } from '../../storage/database'
import { ClientError, problem } from '../../domain/errors'

interface FeedOptions {
  disk?: AccountStorage
  client: Pick<Client, 'changes' | 'history' | 'historyContext' | 'threadContext' | 'serverTime'>
  current(): string
  rooms(): Room[]
  received(message: Message): void
  updated(): void
  error(error: ClientError, background: boolean): void
  revoked(rid: string): void
  online(): boolean
}

export class Feeds {
  readonly messages = shallowReactive(new Map<string, Message[]>())
  readonly sync = shallowReactive(new Map<string, RoomSync>())
  readonly loading = shallowReactive(new Set<string>())
  readonly stale = shallowReactive(new Set<string>())
  private readonly earlier = shallowReactive(new Map<string, HistoryKey>())
  private tombstones = new Map<string, Set<string>>()
  private readonly pages = new Map<string, Promise<void>>()
  private tasks = new Map<string, Promise<void>>()
  private generation = new Map<string, number>()
  private timer?: ReturnType<typeof setTimeout>
  private readonly backlog = new Set<string>()
  private readonly positionTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private processing = false
  private stopped = false
  private cycle = 0

  constructor(private readonly io: FeedOptions) {}

  private allowed(rid: string, generation: number) {
    return !this.stopped && generation === (this.generation.get(rid) ?? 0)
      && this.io.rooms().some(room => room.id === rid && (!room.encrypted || room.keyState === 'ready'))
  }

  async restore() {
    const infos = await this.io.disk?.syncData() ?? []
    if (this.stopped) return
    for (const info of infos) this.sync.set(info.rid, info)
  }

  private cursor(rid: string): RoomSync {
    return this.sync.get(rid) ?? { rid, since: 0, viewed: 0, more: true }
  }

  get(rid: string) { return this.messages.get(rid) ?? [] }

  position(rid: string, thread?: string) {
    return this.sync.get(rid)?.positions?.find(entry => entry.thread === thread)
  }

  remember(rid: string, thread?: string, value?: ReadingPosition) {
    if (this.stopped || !this.messages.has(rid)) return
    const existing = this.position(rid, thread)
    if (value?.mid === existing?.mid && value?.top === existing?.top && value?.range === existing?.range) return
    const cursor = this.cursor(rid)
    const positions = (cursor.positions ?? []).filter(entry => entry.thread !== thread)
    if (value) positions.push({ ...value, thread })
    this.sync.set(rid, { ...cursor, positions })
    if (!this.io.disk) return
    clearTimeout(this.positionTimers.get(rid))
    this.positionTimers.set(rid, setTimeout(() => this.savePosition(rid), 280))
  }

  savePosition(rid: string) {
    const timer = this.positionTimers.get(rid)
    if (!timer) return
    clearTimeout(timer)
    this.positionTimers.delete(rid)
    void this.persist(rid, [], []).catch(() => undefined)
  }

  hasEarlier(rid: string) { return this.earlier.has(rid) }

  private mergePage(rid: string, messages: Message[]) {
    const deleted = [...this.tombstones.get(rid) ?? []]
    const feed = reconcile(messages, { updated: this.get(rid), deleted }, rid)
    this.messages.set(rid, feed)
  }

  // Searches and offline collections must cover the whole cache without retaining unrelated rows.
  async includeCached(rid: string, match: (message: Message) => boolean) {
    const before = this.earlier.get(rid)
    const epoch = this.generation.get(rid) ?? 0
    if (!before || !this.io.disk) return
    const found: Message[] = []
    for await (const page of this.io.disk.messagePages(rid, before)) {
      if (!this.allowed(rid, epoch) || this.io.current() !== rid) return
      found.push(...page.messages.filter(match))
    }
    if (found.length) this.mergePage(rid, found)
  }

  private async restorePage(rid: string, epoch: number, before?: HistoryKey) {
    const disk = this.io.disk
    if (!disk || this.io.rooms().find(room => room.id === rid)?.encrypted) {
      this.mergePage(rid, [])
      return
    }
    const page = await disk.messagePage(rid, before)
    if (!this.allowed(rid, epoch) || before !== this.earlier.get(rid)) return
    if (page.next) this.earlier.set(rid, page.next)
    else this.earlier.delete(rid)
    this.mergePage(rid, page.messages)
  }

  async load(rid: string, view = false) {
    const epoch = this.generation.get(rid) ?? 0
    if (!this.allowed(rid, epoch)) return
    if (!this.messages.has(rid)) {
      this.earlier.delete(rid)
      await this.restorePage(rid, epoch)
      if (!this.allowed(rid, epoch)) return
      this.preview(rid, false)
    }
    if (view) {
      this.sync.set(rid, { ...this.cursor(rid), viewed: Date.now() })
      const mid = this.position(rid)?.mid
      while (mid && this.earlier.has(rid) && !this.get(rid).some(item => item.id === mid)) {
        await this.restorePage(rid, epoch, this.earlier.get(rid))
        if (!this.allowed(rid, epoch) || rid !== this.io.current()) return
      }
      await this.persist(rid, [], [])
    }
  }

  private async persist(rid: string, changed: Message[], deleted: string[]) {
    if (!this.io.disk || this.stopped || this.io.rooms().find(room => room.id === rid)?.encrypted) return
    try {
      await this.io.disk.saveChanges(this.cursor(rid), changed, deleted)
      this.io.updated()
    } catch (error) {
      this.io.error(problem(error), false)
      throw error
    }
  }

  private preview(rid: string, force: boolean) {
    const room = this.io.rooms().find(r => r.id === rid)
    if (!room) return
    const latest = this.get(rid).findLast(inTimeline)
    if (force || latest && latest.time >= room.lastTime) {
      room.lastText = room.encrypted ? { key: 'common.encrypted' } : latest ? preview(latest) : ''
      if (latest) room.lastTime = latest.time
    }
  }

  async apply(rid: string, changes: Changes, next?: RoomSync) {
    const epoch = this.generation.get(rid) ?? 0
    if (!this.allowed(rid, epoch)) return
    const blocked = this.tombstones.get(rid) ?? new Set<string>()
    for (const id of changes.deleted) blocked.add(id)
    this.tombstones.set(rid, blocked)
    const previous = this.get(rid)
    const old = new Map(previous.map(m => [m.id, m]))
    const updated = changes.updated.filter(m => !blocked.has(m.id) && m.rid === rid && (!old.has(m.id) || old.get(m.id)!.updated <= m.updated))
    const result = updated.length || changes.deleted.length ? reconcile(previous, { updated, deleted: changes.deleted }, rid) : previous
    const last = previous.findLast(inTimeline)
    this.messages.set(rid, result)
    this.preview(rid, !!last && blocked.has(last.id))
    for (const message of updated) this.io.received(message)
    const before = this.cursor(rid)
    if (next) this.sync.set(rid, { ...next, positions: before.positions, viewed: Math.max(next.viewed, before.viewed) })
    try {
      const changed = result.filter(m => old.get(m.id) !== m)
      await this.persist(rid, changed, changes.deleted)
    } catch (error) {
      const current = this.sync.get(rid)
      if (next && current && this.allowed(rid, epoch) && current.since === next.since) {
        this.sync.set(rid, { ...before, positions: current.positions, viewed: current.viewed })
      }
      throw error
    }
  }

  refresh(rid: string): Promise<void> {
    this.backlog.delete(rid)
    // A refresh must see the cursor committed by an in-flight history page.
    const page = this.pages.get(rid)
    if (page) {
      const epoch = this.generation.get(rid) ?? 0
      const resume = () => this.allowed(rid, epoch) ? this.refresh(rid) : undefined
      return page.then(resume, resume)
    }
    const previous = this.tasks.get(rid)
    if (previous) return previous
    const task = this.update(rid).finally(() => {
      if (task === this.tasks.get(rid)) {
        this.tasks.delete(rid)
        this.loading.delete(rid)
      }
    })
    this.tasks.set(rid, task)
    return task
  }

  private async update(rid: string) {
    const epoch = this.generation.get(rid) ?? 0
    const room = this.io.rooms().find(r => r.id === rid)
    if (!room || !this.allowed(rid, epoch) || !this.io.online()) return
    this.loading.add(rid)
    try {
      await this.load(rid)
      if (!this.allowed(rid, epoch)) return
      const cursor = this.cursor(rid)
      // Include in-flight edits. Device clocks may be far ahead of the server.
      const since = Math.max(1, (this.io.client.serverTime?.() ?? Date.now()) - 5000)
      let changes: Changes = { updated: [], deleted: [] }
      let more = cursor.more
      let oldest = cursor.oldest
      let oldestOffset = cursor.oldestOffset
      const cached = this.get(rid)
      if (!cached.length && rid !== this.io.current() && this.io.disk) {
        this.sync.delete(rid)
        return
      }
      const from = Math.min(cursor.since, since)
      if (from && cached.length) changes = await this.io.client.changes(rid, from)
      if (!cursor.since || !cached.length || !oldest || !this.hasEarlier(rid) && !cached.some(message => message.time === oldest)) {
        const page = await this.io.client.history(room)
        changes.updated = [...page.messages, ...changes.updated]
        more = page.more
        oldest = oldestTime(page.messages)
        oldestOffset = undefined
      }
      // The unpaginated lastUpdate response covers all new messages after this checkpoint.
      // Older edits and isolated search hits must never move the history boundary.
      if (from && oldest && oldest > from) {
        const boundary = oldestTime(changes.updated.filter(message => message.time > from && inTimeline(message)))
        if (boundary && boundary < oldest) {
          oldest = boundary
          oldestOffset = undefined
        }
      }
      if (!this.allowed(rid, epoch)) return
      await this.apply(rid, changes, { rid, since, viewed: cursor.viewed || Date.now(), more, oldest, oldestOffset })
      this.stale.delete(rid)
    } catch (error) {
      if (!this.allowed(rid, epoch)) return
      const failure = problem(error)
      if (failure.reason === 'denied' || failure.reason === 'missing') { this.io.revoked(rid); return }
      this.stale.add(rid)
      if (failure.reason === 'unsupported') {
        try {
          const page = await this.io.client.history(room)
          if (this.allowed(rid, epoch)) await this.apply(rid, { updated: page.messages, deleted: [] },
            { ...this.cursor(rid), oldest: oldestTime(page.messages), oldestOffset: undefined, more: page.more })
        } catch (fallback) { this.io.error(problem(fallback), rid !== this.io.current()) }
      } else this.io.error(failure, rid !== this.io.current())
    }
  }

  async context(rid: string, query: HistoryQuery, current?: HistoryRange, thread?: string): Promise<HistoryRange | undefined> {
    const epoch = this.generation.get(rid) ?? 0
    if (!this.io.online() || !this.allowed(rid, epoch)) return
    const anchor = 'aroundId' in query ? query.aroundId : 'previous' in query ? query.previous : 'next' in query ? query.next : undefined
    const page = thread
      ? anchor && await this.io.client.threadContext?.(rid, thread, anchor)
      : await this.io.client.historyContext?.(rid, query)
    if (!page || !this.allowed(rid, epoch)) return
    const entries = page.messages.filter(m => m.rid === rid && (thread ? m.thread === thread : inTimeline(m)))
    if (!entries.length && !current) return
    // Keep an isolated reading window separate from the checkpoint of the live tail.
    const previous = current && 'next' in query ? current.previous : page.previous
    const next = current && 'previous' in query ? current.next : page.next
    const times = entries.map(m => m.time)
    const from = Math.min(current?.from ?? Infinity, ...times)
    const to = Math.max(current?.to ?? -Infinity, ...times)
    if ('aroundId' in query && !entries.some(m => m.id === query.aroundId)) throw new ClientError('missing')
    if (current && ('previous' in query && previous && from >= current.from ||
      'next' in query && next && to <= current.to)) throw new ClientError('invalid')
    await this.apply(rid, { updated: entries, deleted: [] })
    const unreadSince = 'lastSeen' in query ? query.lastSeen : current?.unreadSince
    if (this.allowed(rid, epoch)) return { from, to, previous, next, unreadSince }
  }

  async older(room: Room) {
    const rid = room.id
    if (this.loading.has(rid)) return this.pages.get(rid)
    this.loading.add(rid)
    const page = this.loadOlder(room).finally(() => {
      if (this.pages.get(rid) !== page) return
      this.pages.delete(rid)
      this.loading.delete(rid)
    })
    this.pages.set(rid, page)
    return page
  }

  private async loadOlder(room: Room) {
    const rid = room.id
    const epoch = this.generation.get(rid) ?? 0
    if (!this.allowed(rid, epoch)) return
    const beforePage = this.earlier.get(rid)
    if (beforePage) {
      await this.restorePage(rid, epoch, beforePage)
      if (!this.allowed(rid, epoch)) return
      const cursor = this.cursor(rid)
      if (!cursor.more || !cursor.oldest || beforePage.time > cursor.oldest) return
    }
    if (!this.io.online()) return
    // A search hit or an edit may be much older than the contiguous history window.
    const { oldest: before, oldestOffset: offset } = this.cursor(rid)
    const page = offset ? await this.io.client.history(room, before, offset) : await this.io.client.history(room, before)
    if (!this.allowed(rid, epoch)) return
    const oldest = oldestTime(page.messages) ?? before
    // Include the boundary again so replies with the same millisecond are not skipped.
    // Only a full page of equal timestamps needs a nonzero offset.
    const tied = before !== undefined && oldest === before && page.messages.length > 0
    const seen = tied && offset ? new Set(this.get(rid).map(message => message.id)) : undefined
    const more = page.more && oldest !== undefined && (!before || oldest < before ||
      tied && (!seen || page.messages.some(message => !seen.has(message.id))))
    const oldestOffset = tied && more ? (offset ?? 0) + page.messages.length : undefined
    await this.apply(rid, { updated: page.messages, deleted: [] }, { ...this.cursor(rid), oldest, oldestOffset, more })
  }

  background() {
    if (this.stopped || !this.io.online()) return
    const current = this.io.current()
    const views = Object.fromEntries([...this.sync].filter(([, info]) => info.since).map(([id, value]) => [id, value.viewed]))
    for (const room of syncOrder(this.io.rooms(), current, views)) {
      if (room.id !== current && (!room.encrypted || room.keyState === 'ready')) this.backlog.add(room.id)
    }
    // Polling can be more frequent than a pass through all rooms. Don't restart at the first room.
    const foreground = current ? this.refresh(current) : Promise.resolve()
    if (this.processing) return
    this.processing = true
    const cycle = this.cycle
    const next = async () => {
      if (cycle !== this.cycle || this.stopped) return
      const rid = this.backlog.values().next().value
      if (!rid || !this.io.online()) { this.processing = false; return }
      await this.refresh(rid)
      if (this.stopped || cycle !== this.cycle) return
      if (rid !== this.io.current() && this.io.disk && !this.stale.has(rid)) this.messages.delete(rid)
      this.timer = setTimeout(next, 900)
    }
    void foreground.then(next)
  }

  reset(rid: string) {
    clearTimeout(this.positionTimers.get(rid))
    this.positionTimers.delete(rid)
    this.backlog.delete(rid)
    this.generation.set(rid, (this.generation.get(rid) ?? 0) + 1)
    this.tasks.delete(rid)
    this.pages.delete(rid)
    this.loading.delete(rid)
    this.messages.delete(rid)
    this.earlier.delete(rid)
    this.sync.delete(rid)
    this.stale.delete(rid)
    this.tombstones.delete(rid)
  }

  clear() {
    this.cycle++
    clearTimeout(this.timer)
    this.processing = false
    this.backlog.clear()
    for (const rid of new Set([...this.sync.keys(), ...this.messages.keys(), ...this.tasks.keys(), ...this.pages.keys()])) this.reset(rid)
  }

  stop() {
    for (const rid of this.positionTimers.keys()) this.savePosition(rid)
    this.stopped = true
    this.clear()
  }
}

function oldestTime(messages: Message[]) {
  let oldest: number | undefined
  for (const message of messages) if (oldest === undefined || message.time < oldest) oldest = message.time
  return oldest
}
