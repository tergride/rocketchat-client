import { reactive, shallowReactive } from 'vue'
import { draftKey, inTimeline, mirrorReply, offlineSearch } from '../domain/history'
import { sharedMentions } from '../domain/mentions'
import type { Client, Collection, Connection, Draft, Identity, Message, Outgoing, RelatedKind, Room, Stream, StreamEvent, ThreadFilter, User } from '../domain/model'
import { Outbox } from '../domain/outbox'
import type { AccountSettings, Preferences } from '../domain/settings'
import { ClientError, problem } from '../rocket/errors'
import type { AccountStorage } from '../storage/database'
import { Feeds } from './history'
import { markThreadRead, syncThreadCounts } from '../domain/threads'
import { ThreadCounts } from './threadCounts'

interface Options {
  identity: Identity
  settings: AccountSettings
  preferences: Preferences
  disk?: AccountStorage
  client: Client
  demo: boolean
  notice(text: string): void
  expired(): void
  notify(event: Extract<StreamEvent, { kind: 'notification' }>): void
  saved(): void
  storageChanged(): void
}

export type Panel = Collection | RelatedKind | 'thread'
export class Workspace {
  readonly threadCounts: ThreadCounts
  readonly identity: Identity
  readonly settings: AccountSettings
  readonly client: Client
  readonly disk?: AccountStorage
  readonly feeds: Feeds
  readonly outbox: Outbox
  readonly demo: boolean
  readonly state = reactive({
    connection: 'connecting' as Connection,
    rooms: [] as Room[],
    current: '',
    panel: '' as Panel | '',
    previousPanel: '' as Collection | RelatedKind | '',
    thread: '',
    threadMore: false,
    threadOffset: 0,
    threadOldest: 0,
    threadLoading: false,
    threadReady: false,
    jumpTo: '',
    busy: false,
    queue: [] as Outgoing[],
    typing: new Map<string, string[]>(),
    drafts: new Map<string, Draft>(),
    profiles: new Map<string, User>(),
  })
  readonly activeReads = shallowReactive(new Set<string>())
  private readonly changingFollows = shallowReactive(new Set<string>())
  private unreadUntilReopen = ''
  private verified = false
  private closed = false
  private stream?: Stream
  private live = false
  private refreshTask?: Promise<void>
  private readonly revokedDuringRefresh = new Set<string>()
  private reconnectTask?: Promise<void>
  private nextSettingsCheck = 0
  private ticker?: ReturnType<typeof setTimeout>
  private pendingRooms?: ReturnType<typeof setTimeout>
  private readonly bulkChanges = new Set<string>()
  private typingTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private readingThreads = new Set<string>()
  private lastActivity = new Map<string, number>()
  private lastPresence = 0
  private watched = ''
  private pendingPresence?: Set<string>

  constructor(private readonly io: Options) {
    this.identity = reactive(io.identity)
    this.settings = reactive(io.settings)
    this.client = io.client
    this.disk = io.disk
    this.demo = io.demo
    this.state.profiles.set(this.user.username, this.user)
    this.threadCounts = new ThreadCounts({
      client: this.client, user: this.user.id, expired: io.expired,
      room: () => this.online && (!this.room?.encrypted || this.room.keyState === 'ready') ? this.room : undefined,
      saved: () => { void this.disk?.saveRooms(this.state.rooms).catch(error => this.error(error)) },
    })
    this.feeds = new Feeds({
      disk: this.disk, client: this.client, current: () => this.state.current, rooms: () => this.state.rooms,
      received: m => {
        const existing = this.state.profiles.get(m.author.username)
        this.state.profiles.set(m.author.username, {
          ...m.author, status: existing?.status ?? m.author.status, statusText: existing?.statusText ?? m.author.statusText,
        })
        if (this.state.queue.length) void this.outbox.acknowledge(m).catch(e => this.error(e))
      },
      error: (e, background) => this.error(e, background || e.reason === 'offline'),
      revoked: rid => this.revoke(rid),
      updated: () => io.storageChanged(), online: () => this.online,
    })
    this.outbox = new Outbox({
      disk: this.disk, client: this.client, queue: this.state.queue, userId: this.user.id,
      ready: () => this.online && this.verified, room: rid => this.findRoom(rid),
      limits: () => this.server,
      refreshLimits: () => this.refreshSettings(),
      confirmed: (m, fromFeed) => {
        if (!fromFeed) this.accept(m)
        if (m.thread) void this.fetchMessage(m.thread, m.rid)
      },
      failed: e => this.error(e, true),
      changed: () => io.storageChanged(),
    })
  }

  get key() { return this.identity.key }
  get user() { return this.identity.user }
  get server() { return this.identity.server }
  get room() { return this.findRoom(this.state.current) }
  get online() { return !this.closed && (this.state.connection === 'live' || this.state.connection === 'polling') }
  get closedSession() { return this.closed }
  get messages() { return this.feeds.get(this.state.current) }
  get root() { return this.messages.find(m => m.id === this.state.thread) }
  get unread() { return this.state.rooms.reduce((n, room) => n + (room.muted ? 0 : room.unread || room.threadUnread.length || Number(room.alert)), 0) }
  findRoom(rid: string) { return this.state.rooms.find(r => r.id === rid) }

  async start(preferred?: string) {
    this.state.busy = true
    if (this.disk) {
      try {
        const [rooms, drafts] = await Promise.all([this.disk.rooms(), this.disk.drafts(), this.feeds.restore(), this.outbox.restore()])
        if (this.closed) return
        this.state.rooms = rooms ?? []
        for (const { key, draft } of drafts) this.state.drafts.set(key, draft)
        if (this.state.rooms.length) {
          this.state.current = this.findRoom(preferred ?? '')?.id ?? this.state.rooms[0]!.id
          await this.feeds.load(this.state.current, true)
          this.state.busy = false
        }
      } catch (error) { this.error(error) }
    }
    await this.reconnect(preferred)
    this.state.busy = false
  }

  error(error: unknown, background = false) {
    if (this.closed) return
    const failure = problem(error)
    if (failure.reason === 'expired') { this.io.expired(); return }
    if (failure.reason === 'offline') {
      this.state.connection = 'offline'
      this.verified = false
      this.schedule(8000)
    }
    if (!background && failure.reason !== 'cancel') this.io.notice(failure.message)
  }

  async run<T>(work: () => Promise<T>): Promise<T | undefined> {
    try { return await work() } catch (error) { this.error(error) }
  }

  reconnect(preferred?: string) {
    if (this.closed) return Promise.resolve()
    this.reconnectTask ??= this.connect(preferred).finally(() => { this.reconnectTask = undefined })
    return this.reconnectTask
  }

  private async refreshSettings() {
    const config = await this.client.settings?.()
    if (this.closed || !config) return
    Object.assign(this.identity.server, config)
    this.nextSettingsCheck = Date.now() + 120000
  }

  private async connect(preferred?: string) {
    try {
      if (!this.verified) {
        const [me] = await Promise.all([this.client.me(), this.refreshSettings()])
        if (this.closed) return
        Object.assign(this.identity, me)
        this.state.profiles.set(this.user.username, this.user)
      } else if (this.client.settings && (this.server.readOnly || Date.now() >= this.nextSettingsCheck)) {
        await this.refreshSettings()
        if (this.closed) return
      }
      await this.refreshRooms(preferred)
      if (this.closed) return
      this.verified = true
      this.state.connection = this.demo || this.live ? 'live' : 'polling'
      if (!this.stream) this.stream = this.client.stream(event => this.event(event))
      this.stream.watch(this.state.current || undefined)
      this.watchPeople()
      this.feeds.background()
      this.outbox.pump()
    } catch (error) {
      this.verified = false
      this.state.connection = 'offline'
      this.error(error, problem(error).reason === 'offline')
    } finally { this.schedule() }
  }

  private schedule(delay?: number) {
    clearTimeout(this.ticker)
    if (this.closed || this.demo) return
    const interval = this.state.connection === 'live' ? 120000 : this.online ? 12000 : 15000
    this.ticker = setTimeout(() => { void this.reconnect() }, delay ?? interval)
  }

  private watchPeople() {
    if (!this.client.presence || !this.online) return
    const ordered = [this.room, ...this.state.rooms].flatMap(room => room?.peerId ? [room.peerId] : [])
    const ids = [...new Set([this.user.id, ...ordered])].slice(0, 100)
    this.stream?.presence?.(ids)
    const selection = ids.join(',')
    if (Date.now() - this.lastPresence < 60000 && this.watched === selection) return
    this.watched = selection
    const pending = new Set(ids)
    this.pendingPresence = pending
    this.lastPresence = Date.now()
    void this.client.presence(ids).then(users => {
      if (this.closed || pending !== this.pendingPresence) return
      const byId = new Map(users.map(user => [user.id, user]))
      const current = byId.get(this.user.id)
      if (current?.status && pending.has(current.id)) {
        this.user.status = current.status
        this.user.statusText = current.statusText
        this.state.profiles.set(this.user.username, this.user)
      }
      for (const room of this.state.rooms) {
        if (!room.peerId || !room.peer || !pending.has(room.peerId)) continue
        const profile = byId.get(room.peerId)
        this.state.profiles.set(room.peer, profile ?? { id: room.peerId, username: room.peer, name: room.title, status: 'offline' })
      }
    }).catch(() => undefined).finally(() => {
      if (this.pendingPresence === pending) this.pendingPresence = undefined
    })
  }

  refreshRooms(preferred?: string) {
    if (this.closed) return Promise.resolve()
    // A concurrent request can reflect a newer subscription event than the in-flight snapshot.
    // Waiters on the same snapshot share one follow-up request.
    if (this.refreshTask) return this.refreshTask.then((): Promise<void> => this.refreshTask ?? this.refreshRooms(preferred))
    this.refreshTask = this.loadRooms(preferred).finally(() => {
      this.revokedDuringRefresh.clear()
      this.refreshTask = undefined
    })
    return this.refreshTask
  }

  private async loadRooms(preferred?: string) {
    const checkedAt = this.client.serverTime?.() ?? Date.now()
    const snapshot = await this.client.rooms()
    if (this.closed) return
    for (const id of this.revokedDuringRefresh) this.client.encryption?.forget(id)
    const rooms = snapshot.filter(room => !this.revokedDuringRefresh.has(room.id))
    const existing = new Set(rooms.map(r => r.id))
    for (const old of [...this.state.rooms]) if (!existing.has(old.id)) this.revoke(old.id)
    let reopen = false
    for (const room of rooms) {
      if (room.peer && room.peerId && this.state.profiles.get(room.peer)?.id !== room.peerId) {
        this.state.profiles.set(room.peer, { id: room.peerId, username: room.peer, name: room.title })
      }
      const previous = this.findRoom(room.id)
      syncThreadCounts(room, previous, checkedAt)
      if (previous && (room.encrypted !== previous.encrypted || room.keyState !== previous.keyState)) {
        if (this.state.current === room.id) {
          this.closePanel()
          reopen = true
        }
        if (room.encrypted && !previous.encrypted) this.forgetHistory(room.id)
        else this.feeds.reset(room.id)
      }
    }
    this.state.rooms = rooms
    if (this.client && this.demo) {
      const first = rooms[0]
      if (first) for (const person of (await this.client.members(first, 0)).members) this.state.profiles.set(person.username, person)
    }
    if (this.closed) return
    if (!this.room) {
      const selected = this.findRoom(preferred ?? '') ?? rooms[0]
      this.state.current = selected?.id ?? ''
      this.closePanel()
    }
    this.stream?.watch(this.state.current || undefined)
    this.io.saved()
    await this.disk?.saveRooms(rooms).catch(error => this.error(error))
    if (reopen && this.online && this.room) await this.feeds.refresh(this.room.id)
    if (this.online) { this.watchPeople(); this.outbox.pump() }
  }

  async refreshKeys() {
    if (this.refreshTask) await this.refreshTask
    if (!this.closed) await this.refreshRooms()
  }

  async setEncryption(rid: string, value: boolean) {
    const room = this.findRoom(rid)
    const keys = this.client.encryption
    if (!this.online || !room || !keys || !this.server.encryption?.enabled) throw new ClientError('denied')
    if (room.type === 'p' && this.server.encryption.forcePrivate && !value) throw new ClientError('denied')
    if (this.state.queue.some(item => item.rid === rid)) {
      throw new ClientError('denied', 'Сначала отправьте или отмените исходящие сообщения в этой комнате.')
    }
    if (value === room.encrypted) return
    try {
      await keys.setEnabled(room, value)
    } finally {
      // Check the server even after a timeout. The room mode may have changed.
      try { await this.refreshKeys() }
      catch (error) {
        this.verified = false
        this.state.connection = 'offline'
        this.schedule(3000)
        this.error(error, true)
        throw error
      }
    }
    if (this.findRoom(rid)?.encrypted !== value) {
      throw new ClientError('denied', 'Сервер не подтвердил смену режима шифрования.')
    }
  }

  async resetKeys(method: string, code: string) {
    if (!this.online || !this.client.encryption) throw new ClientError('offline')
    await this.client.encryption.reset(method, code)
    if (this.closed) return
    // Rocket.Chat revokes login tokens on all devices when the account keys are reset.
    this.io.expired()
    this.io.notice('Ключи сброшены. Войдите снова и настройте новый пароль шифрования.')
  }

  lockKeys() {
    this.client.encryption?.lock()
    for (const room of this.state.rooms) if (room.encrypted || room.keyState) {
      room.keyState = 'locked'
      this.feeds.reset(room.id)
      if (room.id === this.state.current) this.closePanel()
    }
  }

  private forgetHistory(rid: string) {
    this.feeds.reset(rid)
    void this.disk?.forgetRoom(rid).catch(e => this.error(e))
  }

  private revoke(rid: string) {
    if (this.refreshTask) this.revokedDuringRefresh.add(rid)
    this.client.encryption?.forget(rid)
    if (this.unreadUntilReopen === rid) this.unreadUntilReopen = ''
    if (this.state.current === rid) {
      this.closePanel()
      this.state.current = ''
      this.stream?.watch()
    }
    this.state.rooms = this.state.rooms.filter(room => room.id !== rid)
    this.forgetHistory(rid)
    void this.disk?.saveRooms(this.state.rooms).catch(e => this.error(e))
  }

  private event(event: StreamEvent) {
    if (this.closed) return
    switch (event.kind) {
      case 'session-revoked':
        this.io.expired()
        break
      case 'state':
        this.live = event.state === 'connected'
        if (this.live) this.lastPresence = 0
        if (event.state === 'denied') this.verified = false
        if (this.online) this.state.connection = this.live ? 'live' : 'polling'
        if (this.live || event.state === 'denied') void this.reconnect()
        else this.schedule(6000)
        break
      case 'key-request':
        if (this.online && this.findRoom(event.rid)?.encrypted) this.client.encryption?.requestReceived(event.rid, event.keyId)
        break
      case 'rooms':
        if (event.removed && event.rid) this.revoke(event.rid)
        if (event.bulk && event.rid) this.bulkChanges.add(event.rid)
        clearTimeout(this.pendingRooms)
        this.pendingRooms = setTimeout(() => {
          void this.refreshRooms().then(() => {
            if (!this.live && event.rid && event.rid === this.state.current && !event.removed) this.bulkChanges.add(event.rid)
            for (const rid of this.bulkChanges) {
              if (this.findRoom(rid)) void this.feeds.refresh(rid)
            }
            this.bulkChanges.clear()
          }).catch(e => this.error(e, true))
        }, 500)
        break
      case 'message':
        this.accept(event.message)
        break
      case 'delete':
        void this.deleted(event.rid, event.id)
        break
      case 'notification':
        if (!this.findRoom(event.rid)?.muted && this.settings.notifications) this.io.notify(event)
        break
      case 'typing': {
        if (event.username === this.user.username || event.username === this.user.name || !event.username) return
        const key = draftKey(event.rid, event.thread)
        const id = key + event.username
        const names = this.state.typing.get(key)?.filter(n => n !== event.username) ?? []
        clearTimeout(this.typingTimers.get(id))
        if (event.active) {
          names.push(event.username)
          this.typingTimers.set(id, setTimeout(() => this.event({ ...event, active: false }), 6000))
        } else this.typingTimers.delete(id)
        this.state.typing.set(key, names)
        break
      }
      case 'presence':
        // A live update supersedes the earlier snapshot for this user only.
        this.pendingPresence?.delete(event.id)
        if (event.id === this.user.id) {
          this.user.status = event.status
          this.user.statusText = event.text
        }
        for (const user of this.state.profiles.values()) if (user.id === event.id) {
          user.status = event.status
          user.statusText = event.text
        }
    }
  }

  private accept(message: Message) {
    if (this.closed || !this.findRoom(message.rid)) return
    void this.feeds.apply(message.rid, { updated: [message], deleted: [] }).catch(e => this.error(e))
  }

  async fetchMessage(id: string, rid: string) {
    if (!this.online) return
    try {
      const message = await this.client.get(id)
      if (message.rid === rid) this.accept(message)
    } catch (error) {
      if (problem(error).reason === 'missing') await this.deleted(rid, id)
      else this.error(error)
    }
  }

  private async deleted(rid: string, id: string) {
    if (this.closed) return
    if (this.state.thread === id) this.closePanel()
    await this.feeds.apply(rid, { updated: [], deleted: [id] }).catch(e => this.error(e))
  }

  async openRoom(rid: string) {
    if (!this.findRoom(rid) || this.closed) return
    this.unreadUntilReopen = ''
    this.closePanel()
    this.state.jumpTo = ''
    this.state.current = rid
    this.stream?.watch(rid)
    this.watchPeople()
    this.io.saved()
    await this.feeds.load(rid, true).catch(e => this.error(e))
    if (this.state.current === rid) await this.feeds.refresh(rid)
  }

  async navigate(rid: string) {
    if (!this.findRoom(rid) && this.refreshTask) await this.refreshTask
    if (this.closed) return
    if (!this.findRoom(rid)) await this.refreshRooms(rid)
    if (!this.findRoom(rid)) throw new ClientError('denied', 'Комната недоступна для этого аккаунта.')
    await this.openRoom(rid)
  }

  async openRelated(rid: string) {
    const parent = this.state.current
    if (!this.findRoom(rid)) {
      if (!this.online) throw new ClientError('offline')
      await this.client.join(rid, true)
    }
    if (!this.closed && parent === this.state.current) await this.navigate(rid)
  }

  async openTarget(rid: string, id: string, fromNotice = false) {
    await this.navigate(rid)
    if (!id || this.closed || this.state.current !== rid) return
    if (this.room?.encrypted && this.room.keyState !== 'ready') throw new ClientError('denied', 'Для перехода к сообщению откройте ключи комнаты.')
    if (this.online) {
      const target = await this.client.get(id)
      if (this.closed || this.state.current !== rid) return
      if (target.rid !== rid || target.id !== id) throw new ClientError('denied')
      await this.feeds.apply(rid, { updated: [target], deleted: [] })
    }
    const message = this.messages.find(m => m.id === id && m.rid === rid)
    if (!message) throw new ClientError('missing', this.online ? 'Сообщение недоступно.' : 'Сообщения нет на этом устройстве.')
    await this.jump(message, fromNotice)
  }

  closePanel() {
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
    if (this.state.current !== message.rid || !this.server.threads) return
    if (this.state.panel === 'thread' && this.state.thread === id) return
    const previous = this.state.panel === 'thread' ? this.state.previousPanel : this.state.panel
    this.closePanel()
    this.state.previousPanel = previous
    this.state.panel = 'thread'
    this.state.thread = id
    if (!this.root) await this.fetchMessage(id, message.rid)
    if (this.state.thread !== id) return
    await this.moreThread()
  }

  async readThread(id: string) {
    if (!this.online || !this.state.threadReady || this.state.thread !== id || this.readingThreads.has(id) || !this.room?.threadUnread.includes(id)) return
    const rid = this.room.id
    this.readingThreads.add(id)
    const lastReply = this.messages.findLast(message => message.thread === id)?.time
    try {
      await this.client.readThread(id)
      const room = this.findRoom(rid)
      if (room) {
        markThreadRead(room, id, lastReply)
        await this.disk?.saveRooms(this.state.rooms)
      }
    } catch (error) {
      if (problem(error).reason !== 'unsupported') this.error(error, true)
    } finally { this.readingThreads.delete(id) }
  }

  async moreThread() {
    if (!this.online || this.state.threadLoading) return
    const { thread, current, threadOffset } = this.state
    this.state.threadLoading = true
    try {
      const data = await this.client.thread(thread, threadOffset)
      if (this.state.thread !== thread || this.state.current !== current || this.closed) return
      if (data.messages.some(message => message.rid !== current || message.thread !== thread)) throw new ClientError('invalid')
      this.state.threadOffset += data.messages.length
      if (data.messages.length) this.state.threadOldest = Math.min(...data.messages.map(m => m.time))
      this.state.threadMore = data.more
      await this.feeds.apply(current, { updated: data.messages, deleted: [] })
      if (this.state.thread === thread && this.state.current === current) this.state.threadReady = true
    } catch (error) { this.error(error) }
    finally { if (this.state.thread === thread) this.state.threadLoading = false }
  }

  async list(kind: Exclude<Collection, 'members' | 'files'>, filter: ThreadFilter, query: string, offset: number) {
    const { current } = this.state
    if (this.room?.encrypted && kind === 'search') throw new ClientError('denied', 'Зашифрованные сообщения недоступны для поиска.')
    if (this.room?.encrypted && this.room.keyState !== 'ready') throw new ClientError('denied', 'Сначала откройте ключи комнаты.')
    if (this.online) {
      const data = await this.client.list(current, kind, filter, query, offset)
      if (current === this.state.current) await this.feeds.apply(current, { updated: data.messages, deleted: [] })
      return data
    }
    const messages = kind === 'search' ? offlineSearch(this.messages, query) : this.messages.filter(m =>
      kind === 'starred' ? m.starred : kind === 'pinned' ? m.pinned
        : m.replies && (filter === 'all' || (filter === 'following' ? m.following : this.room?.threadUnread.includes(m.id))))
    return { messages, more: false, count: messages.length }
  }

  async jump(message: Message, fromNotice = false) {
    if (message.rid !== this.state.current || !this.room) return
    if (!inTimeline(message) || fromNotice && message.thread && this.server.threads) {
      await this.openThread(message)
      if (this.closed || this.state.current !== message.rid || this.state.thread !== message.thread) return
    } else this.closePanel()
    this.state.jumpTo = message.id
  }

  draft(thread?: string) {
    return this.state.drafts.get(draftKey(this.state.current, thread))
  }

  mirror() {
    return mirrorReply(this.identity.preference, this.root?.replies ?? 0)
  }

  updateDraft(draft: Draft, thread?: string) {
    const key = draftKey(this.state.current, thread)
    const value = draft.text || draft.replyTo || draft.mirror !== undefined ? { ...draft } : undefined
    if (value) this.state.drafts.set(key, value)
    else this.state.drafts.delete(key)
    void this.disk?.saveDraft(key, value).catch(e => this.error(e))
    const last = this.lastActivity.get(key) ?? 0
    if (this.settings.sendTyping && this.online && (Date.now() - last > 2000 || !draft.text)) {
      this.stream?.typing(this.state.current, !!draft.text, thread)
      this.lastActivity.set(key, Date.now())
    }
  }

  async send(text: string, files: File[], thread?: string, mirror?: boolean) {
    if (this.server.maxMessage > 0 && text.length > this.server.maxMessage) throw new ClientError('large', 'Слишком длинное сообщение.')
    const rid = this.state.current
    await this.outbox.enqueue({ rid, text, files, thread, mirror, maxFile: this.server.maxFile, limitMB: this.io.preferences.outboxMB })
    this.state.drafts.delete(draftKey(rid, thread))
    this.stream?.typing(rid, false, thread)
  }

  async read(room: Room, value: boolean, source: 'manual' | 'visible' = 'manual') {
    if (!this.online || this.activeReads.has(room.id) || room.encrypted && room.keyState !== 'ready') return
    if (source === 'visible' && this.unreadUntilReopen === room.id) return
    this.activeReads.add(room.id)
    try {
      await this.client.read(room.id, value)
      const current = this.findRoom(room.id)
      if (!current || this.closed) return
      if (this.state.current === room.id) this.unreadUntilReopen = value ? '' : room.id
      Object.assign(current, { unread: value ? 0 : 1, mentions: 0, alert: !value, lastRead: value ? this.client.serverTime?.() ?? Date.now() : 0 })
      await this.disk?.saveRooms(this.state.rooms)
    } catch (error) { this.error(error, value) }
    finally { this.activeReads.delete(room.id) }
  }

  async toggle(room: Room, flag: 'favorite' | 'muted') {
    const value = !room[flag]
    if (flag === 'favorite') await this.client.favorite(room.id, value)
    else await this.client.mute(room.id, value)
    const current = this.findRoom(room.id)
    if (current) current[flag] = value
    await this.disk?.saveRooms(this.state.rooms)
  }

  async remove(message: Message) {
    await this.client.remove(message.rid, message.id)
    await this.deleted(message.rid, message.id)
  }

  async edit(message: Message, text: string) {
    if (this.server.readOnly) throw new ClientError('denied', 'Рабочее пространство доступно только для чтения.')
    if (!text.trim()) throw new ClientError('invalid', 'Введите текст сообщения.')
    if (message.encrypted && (!message.unlocked || message.attachments.length)) throw new ClientError('denied')
    const share = message.encrypted && !!sharedMentions(text, this.server.encryption)
    if (share) await this.refreshSettings()
    if (this.closed || !this.findRoom(message.rid) || this.server.readOnly) throw new ClientError('denied')
    this.accept(await this.client.edit(message.rid, message.id, text.trim(), message.encrypted, share))
  }

  async react(message: Message, code: string) {
    const own = message.reactions.find(r => r.code === code)?.usernames.includes(this.user.username)
    await this.client.react(message.id, code, !own)
    await this.fetchMessage(message.id, message.rid)
  }

  canChangeFollow(root: Message) {
    // Rocket.Chat adds the author back to the followers when it saves a reply.
    return this.online && !this.changingFollows.has(root.id) && !this.state.queue.some(item =>
      item.rid === root.rid && item.thread === root.id && (item.status === 'waiting' || item.status === 'sending'))
  }

  async flag(message: Message, kind: 'pin' | 'star' | 'follow') {
    if (kind === 'follow') {
      if (!this.canChangeFollow(message)) return
      this.changingFollows.add(message.id)
    }
    const set = !(kind === 'pin' ? message.pinned : kind === 'star' ? message.starred : message.following)
    try {
      await this.client.flag(message.id, kind, set)
      await this.fetchMessage(message.id, message.rid)
    } finally { if (kind === 'follow') this.changingFollows.delete(message.id) }
  }

  stop() {
    this.closed = true
    this.client.encryption?.lock()
    this.outbox.stop()
    this.threadCounts.stop()
    this.feeds.stop()
    this.stream?.stop()
    clearTimeout(this.ticker)
    clearTimeout(this.pendingRooms)
    for (const timer of this.typingTimers.values()) clearTimeout(timer)
    this.state.drafts.clear()
    this.state.typing.clear()
    this.state.profiles.clear()
    this.state.rooms = []
    this.state.queue = []
    this.state.current = ''
    this.closePanel()
  }
}
