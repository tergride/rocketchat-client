import type { ReadUpdate } from '../../domain/notices'
import { supportSections } from '../../domain/support/access'
import { t } from '../../i18n'
import type { TextKey } from '../../i18n/catalog'
import { reactive, watch } from 'vue'
import { temporaryNotice } from './notifications'
import { readReceiptsEnabled } from '../../domain/permissions'
import { RoomActivity } from '../messages/activity'
import { canWrite } from '../../domain/history'
import { MessageActions } from '../messages/actions'
import { Composition } from '../messages/composition'
import type { Client, Collection, Connection, Draft, Identity, Message, Outgoing, ParticipantActivity, RelatedKind, Room, Stream, StreamEvent, SubscriptionChange, User } from '../../domain/model'
import { Outbox } from '../../domain/outbox'
import type { AccountSettings, Preferences } from '../../domain/settings'
import { ClientError, problem } from '../../domain/errors'
import type { AccountStorage } from '../../storage/database'
import { invalidateDownloads, invalidateRoomDownloads } from '../messages/media'
import { Feeds } from '../messages/history'
import { ThreadSession } from '../threads/session'
import { unreadBadge } from '../../domain/room-tools'
import { RoleBadges } from '../rooms/role-badges'
import { RoomManagement } from '../rooms/management'
import { RoomHistory } from '../rooms/history'
import { RoomActions } from '../rooms/actions'
import { AnnouncementInbox } from './announcements'
import { InquiryQueue } from './inquiries'
import { WorkspaceEmojis } from './emoji'
import type { ChatPreferences } from '../../domain/chat-preferences'
import { IdlePresence } from './idle'
import { AccountActions } from './account'
import { syncThreadCounts } from '../../domain/threads'
import { ThreadCounts } from '../threads/counts'

interface Options {
  identity: Identity
  settings: AccountSettings
  preferences: Preferences
  disk?: AccountStorage
  client: Client
  notice(text: TextKey): void
  expired(): void
  updateNotices?(rid?: string, read?: ReadUpdate): void
  newRoom?(rid: string): void
  notify(event: Extract<StreamEvent, { kind: 'notification' }>): void
  saved(): void
  storageChanged(): void
}

type SidePanel = Collection | RelatedKind | 'info' | 'roomNotifications' | 'prune'
export type Panel = SidePanel | 'thread'
export class Workspace {
  readonly threadCounts: ThreadCounts
  readonly identity: Identity
  readonly settings: AccountSettings
  readonly client: Client
  readonly disk?: AccountStorage
  readonly feeds: Feeds
  readonly outbox: Outbox
  readonly state = reactive({
    reminder: undefined as { id: string; start: number } | undefined,
    checkingAccess: false,
    connection: 'connecting' as Connection,
    rooms: [] as Room[],
    current: '',
    plainConsent: undefined as { rid: string } | undefined,
    panel: '' as Panel | '',
    previousPanel: '' as SidePanel | '',
    thread: '',
    threadMore: false,
    threadOffset: 0,
    threadOldest: 0,
    threadLoading: false,
    threadReady: false,
    jumpTo: '',
    busy: false,
    queue: [] as Outgoing[],
    activity: new Map<string, ParticipantActivity[]>(),
    drafts: new Map<string, Draft>(),
    profiles: new Map<string, User>(),
  })
  readonly actions: MessageActions
  readonly composition: Composition
  private verified = false
  private closed = false
  private stream?: Stream
  private live = false
  readonly idle = new IdlePresence(() => this.account.preferences, away => this.stream?.activity?.(away))

  async savePreferences(data: Partial<ChatPreferences>) {
    const before = this.account.preferences.showThreadsInMainChannel
    await this.account.savePreferences(data)
    await this.preferencesChanged(before)
  }

  private async preferencesChanged(before: boolean) {
    if (this.closed) return
    this.idle.schedule()
    if (before !== this.account.preferences.showThreadsInMainChannel) await this.feeds.threadsChanged()
  }
  private openedStream = false
  private lastManualSync = 0
  private navigation = 0
  private lastConnected = 0
  private refreshTask?: Promise<void>
  private readonly updatesDuringRefresh = new Map<string, SubscriptionChange>()
  private readonly revokedDuringRefresh = new Set<string>()
  private reconnectTask?: Promise<void>
  private nextSettingsCheck = 0
  private ticker?: ReturnType<typeof setTimeout>
  private initialPresence?: ReturnType<typeof setTimeout>
  private pendingRooms?: ReturnType<typeof setTimeout>
  private policyChange?: ReturnType<typeof setTimeout>
  private nextPolicyRefresh = 0
  private accountChange?: ReturnType<typeof setTimeout>
  private accountRevision = 0
  private nextAccountRefresh = 0
  private nextRoomSnapshot = 0
  private readonly bulkChanges = new Set<string>()
  readonly activity = new RoomActivity(this.state.activity, () => this.state.current,
    () => (this.server.realNames && this.user.name || this.user.username).trim(),
    () => this.settings.sendTyping && this.live && this.online, () => this.stream)
  private readonly watchActivity: () => void
  readonly threads = new ThreadSession(this)
  readonly inquiries = new InquiryQueue(this)
  readonly announcements = new AnnouncementInbox(this)
  private readonly watchReminders = watch(() => this.state.reminder, (reminder, _, onCleanup) => {
    if (!reminder) return
    const clear = temporaryNotice(this, 'calendar', reminder.id)
    if (!clear) return
    const cancel = watch(() => !this.settings.notifications || !this.account.preferences.notifyCalendarEvents || this.user.status === 'busy',
      disabled => { if (disabled) clear() })
    onCleanup(() => { cancel(); clear() })
  })
  readonly management: RoomManagement
  readonly roleBadges: RoleBadges
  readonly roomHistory = new RoomHistory()
  readonly rooms: RoomActions
  readonly account: AccountActions
  readonly emojis: WorkspaceEmojis
  get encryption() { return this.client.encryption }
  private lastPresence = 0
  private watched = ''
  private pendingPresence?: Set<string>

  constructor(private readonly io: Options) {
    this.identity = reactive(io.identity)
    this.settings = reactive(io.settings)
    this.client = io.client
    this.emojis = new WorkspaceEmojis(this.client, io.disk)
    this.management = new RoomManagement(this.client.roomTools, this)
    this.roleBadges = new RoleBadges(this.client.roomTools)
    this.rooms = new RoomActions(this.client, this)
    this.actions = new MessageActions(this, {
      accept: message => this.accept(message),
      deleted: (rid, id) => this.deleted(rid, id),
      refreshSettings: () => this.refreshSettings(),
    })
    this.composition = new Composition(this, io.preferences)
    this.watchActivity = watch([() => this.state.current, () => this.settings.sendTyping], ([room, enabled], [before]) => {
      if (room !== before) this.activity.clear()
      else if (!enabled) this.activity.silence()
    }, { flush: 'sync' })
    this.account = new AccountActions(this.client, this.identity, this.state.profiles, () => io.saved())
    this.disk = io.disk
    this.state.profiles.set(this.user.username, this.user)
    this.threadCounts = new ThreadCounts({
      client: this.client, user: this.user.id, expired: io.expired,
      room: () => this.online && (!this.room?.encrypted || this.room.keyState === 'ready') ? this.room : undefined,
      saved: () => { void this.disk?.saveRooms(this.state.rooms).catch(error => this.error(error)) },
    })
    this.feeds = new Feeds({
      showThreads: () => this.account.preferences.showThreadsInMainChannel,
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
      uploading: (rid, thread) => this.activity.start(rid, 'uploading', thread),
      attachmentName: () => t('common.attachment'),
      disk: this.disk, client: this.client, queue: this.state.queue, userId: this.user.id,
      ready: () => this.online && this.verified, room: rid => this.findRoom(rid),
      limits: () => this.server,
      refreshLimits: () => this.refreshPolicy(),
      confirmed: (m, fromFeed) => {
        if (!fromFeed) this.accept(m)
        if (m.thread) void this.fetchMessage(m.thread, m.rid)
      },
      failed: e => this.error(e, true),
      changed: () => io.storageChanged(),
    })
  }

  get key() { return this.identity.key }
  dismissReminder(id: string) {
    if (this.state.reminder?.id === id) this.state.reminder = undefined
  }

  updateNotices(rid: string, read?: ReadUpdate) { this.io.updateNotices?.(rid, read) }
  get user() { return this.identity.user }
  get server() { return this.identity.server }
  get room() { return this.findRoom(this.state.current) }
  get online() { return !this.closed && (this.state.connection === 'live' || this.state.connection === 'polling') }
  get canChoosePlain() {
    const policy = this.server.encryption
    const room = this.room
    return !!(this.online && this.client.sendPlain && room?.encrypted && room.keyState !== 'ready' &&
      policy?.enabled && policy.allowUnencrypted && !canWrite(room, this.server.readOnly, true))
  }
  togglePlainText() {
    this.state.plainConsent = this.canChoosePlain && !this.usingPlain ? { rid: this.state.current } : undefined
  }

  get usingPlain() { return this.canChoosePlain && this.state.plainConsent?.rid === this.state.current }
  get supportSections() {
    return this.server.livechat && this.client.support ? supportSections(id => this.management.allowed(id)) : []
  }
  get closedSession() { return this.closed }
  get messages() { return this.feeds.get(this.state.current) }
  get root() { return this.messages.find(m => m.id === this.state.thread) }
  get unread() { return unreadBadge(this.state.rooms, this.account.preferences.unreadAlert) }
  findRoom(rid: string) { return this.state.rooms.find(r => r.id === rid) }

  async start(preferred?: string, authenticated = false) {
    this.state.checkingAccess = !authenticated
    // A new login has already checked the server settings and the current user.
    if (authenticated) {
      this.verified = true
      this.nextSettingsCheck = Date.now() + 120000
    }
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
    try { await this.reconnect(preferred) }
    finally { this.state.busy = this.state.checkingAccess = false }
  }

  error(error: unknown, background = false) {
    if (this.closed) return
    const failure = problem(error)
    if (failure.reason === 'expired') { this.io.expired(); return }
    if (failure.reason === 'offline') {
      this.state.plainConsent = undefined
      this.state.connection = 'offline'
      this.verified = false
      this.schedule(8000)
    }
    if (!background && failure.reason !== 'cancel') this.io.notice(failure.key)
  }

  async run<T>(work: () => Promise<T>): Promise<T | undefined> {
    try { return await work() } catch (error) { this.error(error) }
  }

  resume() {
    if (!this.online || Date.now() - this.lastConnected > 15000) void this.reconnect()
  }

  async verifyAccess() {
    const me = await this.client.me()
    if (this.closed) return
    this.state.profiles.set(me.user.username, me.user)
    Object.assign(this.identity, me, { required: me.required })
    this.account.syncPreferences()
    this.verified = true
    if (!me.required) await this.reconnect()
  }

  refreshActive() {
    if (this.closed || Date.now() - this.lastManualSync < 10000) return
    this.lastManualSync = Date.now()
    if (!this.online || !this.room) void this.reconnect()
    else void this.feeds.refresh(this.room.id)
  }

  reconnect(preferred?: string) {
    if (this.closed || this.identity.required && this.verified) return Promise.resolve()
    this.reconnectTask ??= this.connect(preferred).finally(() => { this.reconnectTask = undefined })
    return this.reconnectTask
  }

  private accountChanged() {
    if (this.closed || !this.client.accountSnapshot) return
    const revision = ++this.accountRevision
    clearTimeout(this.accountChange)
    this.accountChange = setTimeout(async () => {
      if (!this.online || !this.client.accountSnapshot) return
      this.nextAccountRefresh = Date.now() + 3000
      const preferences = this.account.preferences
      const roles = this.user.roles
      try {
        const next = await this.client.accountSnapshot()
        if (this.closed || revision !== this.accountRevision) return
        this.announcements.sync()
        if (roles === this.user.roles && next.roles && (next.roles.length !== roles?.length || next.roles.some(role => !roles?.includes(role)))) {
          this.user.roles = next.roles
          this.announcements.changed(true)
          this.management.reapply()
          this.inquiries.connect(this.live ? this.stream : undefined)
          this.io.saved()
        }
        if (next.preferences && this.account.preferences === preferences) {
          if (next.preference && next.preference !== this.identity.preference) {
            this.identity.preference = next.preference
            this.io.saved()
          }
          if (JSON.stringify(preferences) !== JSON.stringify(next.preferences)) {
            this.client.chatPreferences = next.preferences
            this.account.syncPreferences()
            await this.preferencesChanged(preferences.showThreadsInMainChannel)
          }
        }
      } catch (error) { this.error(error, true) }
    }, Math.max(400, this.nextAccountRefresh - Date.now()))
  }

  private settingsChanged() {
    if (this.closed || !this.client.settings) return
    this.nextSettingsCheck = 0
    clearTimeout(this.policyChange)
    this.policyChange = setTimeout(async () => {
      if (this.closed || !this.online) return
      this.nextPolicyRefresh = Date.now() + 3000
      const previous = this.server.livechat
      try {
        await this.refreshPolicy()
        if (this.closed) return
        if (previous !== this.server.livechat) this.inquiries.connect(this.live ? this.stream : undefined)
        this.stream?.watch(this.state.current || undefined, readReceiptsEnabled(this.room, this.server))
        this.outbox.pump()
      } catch (error) { this.error(error, true) }
    }, Math.max(400, this.nextPolicyRefresh - Date.now()))
  }

  private async refreshSettings() {
    const config = await this.client.settings?.()
    if (this.closed || !config) return
    Object.assign(this.identity.server, config)
    this.nextSettingsCheck = Date.now() + 120000
  }

  async refreshPolicy() {
    const disabled = this.server.encryption?.disabledByServer
    await this.refreshSettings()
    if (!this.canChoosePlain) this.state.plainConsent = undefined
    if (disabled !== this.server.encryption?.disabledByServer) await this.refreshKeys()
  }

  private async connect(preferred?: string) {
    const resumed = this.state.connection === 'offline'
    let delay: number | undefined
    try {
      if (!this.verified) {
        await this.refreshSettings()
        if (this.closed) return
        const me = await this.client.me()
        if (this.closed) return
        Object.assign(this.identity, me, { required: me.required })
        this.account.syncPreferences()
        this.state.profiles.set(this.user.username, this.user)
        if (me.required) {
          this.verified = true
          this.idle.connection(false)
          this.activity.clear()
          this.stream?.stop()
          this.stream = undefined
          this.watched = ''
          this.openedStream = false
          this.lastPresence = 0
          this.pendingPresence = undefined
          this.state.connection = 'connecting'
          return
        }
      } else if (this.client.settings && (this.server.readOnly || Date.now() >= this.nextSettingsCheck)) {
        await this.refreshSettings()
        if (this.closed) return
        if (this.server.displayRoles === false || !this.live) this.accountChanged()
      }
      await this.refreshRooms(preferred)
      if (this.closed) return
      this.lastConnected = Date.now()
      this.verified = true
      this.state.connection = this.live ? 'live' : 'polling'
      if (!this.stream) this.stream = this.client.stream(event => this.event(event))
      this.stream.watch(this.state.current || undefined, readReceiptsEnabled(this.room, this.server))
      void this.announcements.load()
      this.watchPeople()
      this.feeds.background(resumed)
      this.outbox.pump()
    } catch (error) {
      const failure = problem(error)
      if (failure.reason === 'rate') delay = failure.retryMs
      if (!delay || !this.online) {
        this.verified = false
        this.state.connection = 'offline'
      }
      this.error(error, failure.reason === 'offline' || !!delay && this.online)
    } finally { this.schedule(delay) }
  }

  private schedule(delay?: number) {
    clearTimeout(this.ticker)
    if (this.closed || this.identity.required && this.verified) return
    const interval = this.state.connection === 'live' ? 120000 : this.online ? 12000 : 15000
    this.ticker = setTimeout(() => { void this.reconnect() }, delay ?? interval)
  }

  private watchPeople(fallback = false) {
    if (!this.client.presence || !this.online) return
    const ordered = [this.room, ...this.state.rooms].flatMap(room => room?.peerId ? [room.peerId] : [])
    const ids = [...new Set([this.user.id, ...ordered])].slice(0, 100)
    // Opening a different DM changes priority, not the set of contacts.
    const selection = [...ids].sort().join(',')
    const changed = selection !== this.watched
    if (changed) this.stream?.presence?.(ids)
    this.watched = selection
    // The presence snapshot taken before DDP login can report our own device as offline.
    if (!this.openedStream && !fallback && !this.lastPresence) {
      this.initialPresence ??= setTimeout(() => this.watchPeople(true), 2000)
      return
    }
    clearTimeout(this.initialPresence)
    this.initialPresence = undefined
    if (Date.now() - this.lastPresence < (changed ? 10000 : 60000)) return
    const pending = new Set(ids)
    this.pendingPresence = pending
    this.lastPresence = Date.now()
    void this.client.presence(ids).then(users => {
      if (this.closed || pending !== this.pendingPresence) return
      const byId = new Map(users.map(user => [user.id, user]))
      const current = byId.get(this.user.id)
      if (current?.status && pending.has(current.id)) {
        this.account.invalidateStatus()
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
      this.updatesDuringRefresh.clear()
      this.refreshTask = undefined
    })
    return this.refreshTask
  }

  private async loadRooms(preferred?: string) {
    const checkedAt = this.client.serverTime?.() ?? Date.now()
    const permissions = this.management.loadPermissions()
    const snapshot = await this.client.rooms()
    if (this.closed) return
    for (const id of this.revokedDuringRefresh) this.client.encryption?.forget(id)
    const rooms = snapshot.filter(room => !this.revokedDuringRefresh.has(room.id))
    const previousRooms = new Map(this.state.rooms.map(room => [room.id, room]))
    const existing = new Set(rooms.map(r => r.id))
    for (const old of [...this.state.rooms]) if (!existing.has(old.id)) this.revoke(old.id)
    let reopen = ''
    for (const room of rooms) {
      this.management.apply(room)
      if (room.peer && room.peerId && this.state.profiles.get(room.peer)?.id !== room.peerId) {
        this.state.profiles.set(room.peer, { id: room.peerId, username: room.peer, name: room.title })
      }
      // A newer DDP notification can arrive while a REST snapshot is in flight.
      Object.assign(room, this.updatesDuringRefresh.get(room.id))
      const previous = previousRooms.get(room.id)
      syncThreadCounts(room, previous, checkedAt)
      // A message sent between leaving a room and resubscribing can miss the live stream.
      if (this.live && room.id === this.state.current && previous && room.lastTime > previous.lastTime) {
        const last = this.feeds.get(room.id).at(-1)
        if (last && last.time < room.lastTime) reopen = room.id
      }
      if (previous && (room.encrypted !== previous.encrypted || room.keyState !== previous.keyState)) {
        if (this.state.current === room.id) {
          this.threads.closePanel()
          reopen = room.id
        }
        if (room.encrypted && !previous.encrypted) this.forgetHistory(room.id)
        else this.feeds.reset(room.id)
      }
    }
    this.state.rooms = rooms
    this.io.updateNotices?.()
    if (!this.canChoosePlain) this.state.plainConsent = undefined
    // Show authorized subscriptions immediately. Permissions may arrive after a selection or revocation.
    await permissions
    if (this.closed) return
    if (!this.room) {
      const selected = this.findRoom(preferred ?? '') ?? this.state.rooms[0]
      this.state.current = selected?.id ?? ''
      this.threads.closePanel()
    }
    this.stream?.watch(this.state.current || undefined, readReceiptsEnabled(this.room, this.server))
    this.io.saved()
    await this.disk?.saveRooms(this.state.rooms).catch(error => this.error(error))
    if (reopen && this.online && reopen === this.state.current) await this.feeds.refresh(reopen)
    if (this.online) { this.watchPeople(); this.outbox.pump() }
  }

  async refreshKeys() {
    if (this.refreshTask) await this.refreshTask
    if (!this.closed) await this.refreshRooms()
  }

  async resetRoomKey(rid: string) {
    const keys = this.client.encryption
    if (!this.online || !keys?.resetRoomKey || this.room?.id !== rid) throw new ClientError('denied')
    await this.refreshKeys()
    const room = this.room
    if (!this.online || !room || room.id !== rid || !this.management.canManageEncryption(room, true)) throw new ClientError('denied')
    if (this.state.queue.some(item => item.rid === rid)) throw new ClientError('denied', 'errors.pending')
    try { await keys.resetRoomKey(rid) }
    finally { await this.verifyEncryption() }
    if (this.findRoom(rid)?.keyState !== 'ready') throw new ClientError('denied', 'errors.encryptionUnconfirmed')
  }

  private async verifyEncryption() {
    // Check the server even after a timeout. The room mode or key may have changed.
    try { await this.refreshKeys() }
    catch (error) {
      this.verified = false
      this.state.connection = 'offline'
      this.schedule(3000)
      this.error(error, true)
      throw error
    }
  }

  async setEncryption(rid: string, value: boolean) {
    const room = this.findRoom(rid)
    const keys = this.client.encryption
    if (!this.online || !room || !keys || !this.management.canManageEncryption(room)) throw new ClientError('denied')
    if (room.type === 'p' && this.server.encryption?.forcePrivate && !value) throw new ClientError('denied')
    if (this.state.queue.some(item => item.rid === rid)) {
      throw new ClientError('denied', 'errors.pending')
    }
    if (value === room.encrypted) return
    try { await keys.setEnabled(room, value) }
    finally { await this.verifyEncryption() }
    if (this.findRoom(rid)?.encrypted !== value) {
      throw new ClientError('denied', 'errors.encryptionUnconfirmed')
    }
  }

  async resetKeys(method: string, code: string) {
    if (!this.online || !this.client.encryption) throw new ClientError('offline')
    await this.client.encryption.reset(method, code)
    if (this.closed) return
    // Rocket.Chat revokes login tokens on all devices when the account keys are reset.
    this.io.expired()
    this.io.notice('errors.resetKeys')
  }

  lockKeys() {
    this.state.plainConsent = undefined
    this.client.encryption?.lock()
    for (const room of this.state.rooms) if (room.encrypted || room.keyState) {
      room.keyState = 'locked'
      this.feeds.reset(room.id)
      if (room.id === this.state.current) this.threads.closePanel()
    }
  }

  invalidateRoomMedia(rid: string) { invalidateRoomDownloads(this, rid) }

  private forgetHistory(rid: string) {
    this.invalidateRoomMedia(rid)
    this.feeds.reset(rid)
    void this.disk?.forgetRoom(rid).catch(e => this.error(e))
  }

  private revoke(rid: string) {
    if (this.refreshTask) this.revokedDuringRefresh.add(rid)
    this.client.encryption?.forget(rid)
    if (this.state.plainConsent?.rid === rid) this.state.plainConsent = undefined
    this.management.forget(rid)
    this.roomHistory.forget(rid)
    this.rooms.resetReadBarrier(rid)
    if (this.state.current === rid) {
      this.threads.closePanel()
      this.state.current = ''
      this.stream?.watch()
    }
    this.state.rooms = this.state.rooms.filter(room => room.id !== rid)
    this.updateNotices(rid, { kind: 'all' })
    this.forgetHistory(rid)
    void this.disk?.saveRooms(this.state.rooms).catch(e => this.error(e))
  }

  private event(event: StreamEvent) {
    if (this.closed) return
    switch (event.kind) {
      case 'session-revoked':
        this.io.expired()
        break
      case 'announcements':
        this.announcements.changed()
        break
      case 'inquiries':
        this.inquiries.changed()
        break
      case 'state':
        this.live = event.state === 'connected'
        this.roleBadges.subscription(false)
        if (!this.live) this.activity.clear()
        this.inquiries.connect(this.live ? this.stream : undefined)
        this.idle.connection(this.live)
        if (this.live && this.openedStream) {
                this.roleBadges.invalidate()
          this.lastPresence = 0
          this.accountChanged()
        }
        if (event.state === 'denied') this.verified = false
        if (this.online) this.state.connection = this.live ? 'live' : 'polling'
        if (this.live && !this.openedStream) {
          this.openedStream = true
          this.watchPeople()
          // The REST snapshot just started the socket. Reconcile the handshake gap once it settles.
          this.schedule(12000)
        } else if (this.live || event.state === 'denied') void this.reconnect()
        else this.schedule(6000)
        break
      case 'key-request':
        if (this.online && this.findRoom(event.rid)?.encrypted) this.client.encryption?.requestReceived(event.rid, event.keyId)
        break
      case 'avatar':
        this.account.refreshAvatar(event.username, event.tag)
        break
      case 'room-avatar': {
        const room = this.findRoom(event.rid)
        if (room) room.avatarTag = event.tag || undefined
        break
      }
      case 'profile-name':
        this.account.updateName(event)
        for (const room of this.state.rooms) {
          if (room.peerId !== event.id || room.directMembers?.length) continue
          room.peer = event.username
          room.name = event.username
          room.title = event.name
        }
        break
      case 'custom-emoji':
        this.emojis.changedOnServer()
        break
      case 'custom-sounds':
        this.management.invalidateSounds()
        break
      case 'status-presets':
        this.account.invalidateStatus()
        break
      case 'public-setting':
        this.settingsChanged()
        break
      case 'permission':
        this.management.updatePermission(event.permission)
        if (event.permission.id === 'view-l-room') this.inquiries.connect(this.live ? this.stream : undefined)
        break
      case 'account-changed':
        this.accountChanged()
        break
      case 'roles-ready':
        this.roleBadges.subscription(true)
        break
      case 'role-labels':
        this.roleBadges.invalidate()
        break
      case 'badge':
        this.roleBadges.membership(event.user, event.role, event.grant)
        break
      case 'membership': {
        this.roleBadges.membership(this.user.id, event.role, event.grant)
        const roles = new Set(this.user.roles ?? [])
        if (event.grant) roles.add(event.role)
        else roles.delete(event.role)
        this.user.roles = [...roles]
        this.announcements.changed(true)
        this.management.reapply()
        this.inquiries.connect(this.live ? this.stream : undefined)
        this.io.saved()
        break
      }
      case 'roles':
        this.management.forget(event.rid)
        this.event({ kind: 'rooms', rid: event.rid })
        if (event.rid === this.state.current) void this.management.load(event.rid)
        break
      case 'rooms':
        if (event.removed && event.rid) this.revoke(event.rid)
        if (event.latest && event.rid) this.feeds.expectMessage(event.rid, event.latest)
        if (event.newRoom && event.rid) this.io.newRoom?.(event.rid)
        if (event.rid && event.subscription) {
          const room = this.findRoom(event.rid)
          if (room) {
            const previous = room.threadUnread
            Object.assign(room, event.subscription)
            this.updateNotices(room.id)
            if (event.subscription.threadUnread && (previous.length !== room.threadUnread.length ||
              previous.some((id, i) => room.threadUnread[i] !== id))) {
              syncThreadCounts(room, { ...room, threadUnread: previous }, this.client.serverTime?.() ?? Date.now())
            }
          }
          if (this.refreshTask) this.updatesDuringRefresh.set(event.rid, {
            ...this.updatesDuringRefresh.get(event.rid), ...event.subscription,
          })
        }
        if (event.bulk && event.rid && this.findRoom(event.rid)) {
          const { rid, bulk } = event
          if (!bulk.ids.length || bulk.filesOnly) {
            // Files can also belong to older cached pages that are not in memory.
            this.forgetHistory(rid)
            this.bulkChanges.add(rid)
          } else {
            if (bulk.ids.includes(this.state.thread)) this.threads.closePanel()
            this.invalidateRoomMedia(rid)
            void this.disk?.forgetMedia(rid).catch(e => this.error(e))
            void this.feeds.apply(rid, { updated: [], deleted: bulk.ids }).catch(e => this.error(e))
          }
        }
        // Multiple subscription updates can follow one read. Keep removals immediate and coalesce snapshots.
        if (this.pendingRooms) break
        this.pendingRooms = setTimeout(() => {
          this.pendingRooms = undefined
          this.nextRoomSnapshot = Date.now() + 7500
          void this.refreshRooms().then(() => {
            if (!this.live && event.rid && event.rid === this.state.current && !event.removed) this.bulkChanges.add(event.rid)
            for (const rid of this.bulkChanges) {
              if (this.findRoom(rid)) void this.feeds.refresh(rid)
            }
            this.bulkChanges.clear()
          }).catch(e => this.error(e, true))
        }, Math.max(500, this.nextRoomSnapshot - Date.now()))
        break
      case 'messages-read':
        if (event.rid === this.state.current && readReceiptsEnabled(this.room, this.server)) {
          void this.feeds.read(event).catch(e => this.error(e, true))
        }
        break
      case 'message':
        this.accept(event.message)
        break
      case 'delete':
        void this.deleted(event.rid, event.id)
        break
      case 'calendar':
        if (this.client.calendar && this.account.preferences.notifyCalendarEvents && this.settings.notifications && this.user.status !== 'busy') {
          this.state.reminder = { id: event.id, start: event.start }
          this.io.notice('integrations.calendarReminder')
        }
        break
      case 'notification': {
        const room = this.findRoom(event.rid)
        if (room && !room.muted && (!event.senderId || !room.ignored?.includes(event.senderId)) && this.settings.notifications) this.io.notify(event)
        break
      }
      case 'room-activity':
        this.activity.receive(event)
        break
      case 'presence':
        // A live update supersedes the earlier snapshot for this user only.
        this.pendingPresence?.delete(event.id)
        if (event.id === this.user.id) {
          this.account.invalidateStatus()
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
    if (message.private) return this.feeds.showTemporary(message)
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
    if (this.state.thread === id) this.threads.closePanel()
    await this.feeds.apply(rid, { updated: [], deleted: [id] }).catch(e => this.error(e))
  }

  async stepRoom(direction: 'back' | 'forward') {
    if (this.closed) return
    const rid = this.roomHistory.step(direction, this.state.current)
    if (rid) await this.openRoom(rid, false)
  }

  async openRoom(rid: string, record = true) {
    if (!this.findRoom(rid) || this.closed) return
    this.rooms.resetReadBarrier()
    this.threads.closePanel()
    this.state.jumpTo = ''
    const request = ++this.navigation
    if (rid !== this.state.current) {
      this.state.plainConsent = undefined
      this.feeds.quotes.clear()
    }
    if (record) this.roomHistory.visit(this.state.current, rid)
    this.state.current = rid
    this.stream?.watch(rid, readReceiptsEnabled(this.findRoom(rid), this.server))
    this.watchPeople()
    this.io.saved()
    await this.feeds.open(rid, () => request === this.navigation && this.state.current === rid)
  }

  async navigate(rid: string) {
    if (!this.findRoom(rid) && this.refreshTask) await this.refreshTask
    if (this.closed) return
    if (!this.findRoom(rid)) await this.refreshRooms(rid)
    if (!this.findRoom(rid)) throw new ClientError('denied', 'errors.roomDenied')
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
    if (this.online) {
      const target = await this.client.get(id)
      if (this.closed || this.state.current !== rid) return
      if (target.rid !== rid || target.id !== id) throw new ClientError('denied')
      await this.feeds.apply(rid, { updated: [target], deleted: [] })
    }
    if (!this.online && !this.messages.some(item => item.id === id)) {
      await this.feeds.includeCached(rid, item => item.id === id)
      if (this.closed || this.state.current !== rid) return
    }
    const message = this.messages.find(m => m.id === id && m.rid === rid)
    if (!message) throw new ClientError('missing', this.online ? 'errors.messageMissing' : 'errors.missingLocally')
    await this.jump(message, fromNotice)
  }

  async jump(message: Message, fromNotice = false) {
    if (message.rid !== this.state.current || !this.room) return
    if (!this.feeds.includes(message) || fromNotice && message.thread && this.server.threads) {
      await this.threads.openThread(message)
      if (this.closed || this.state.current !== message.rid || this.state.thread !== message.thread) return
    } else this.threads.closePanel()
    this.state.jumpTo = message.id
  }

  stop() {
    this.closed = true
    invalidateDownloads(this, 'media')
    this.inquiries.connect()
    this.announcements.stop()
    this.watchReminders()
    this.watchActivity()
    this.activity.clear()
    this.roleBadges.show(false)
    this.client.encryption?.lock()
    this.idle.connection(false)
    this.account.stop()
    this.emojis.stop()
    this.outbox.stop()
    this.threadCounts.stop()
    this.feeds.stop()
    this.stream?.stop()
    clearTimeout(this.initialPresence)
    clearTimeout(this.ticker)
    clearTimeout(this.pendingRooms)
    clearTimeout(this.policyChange)
    clearTimeout(this.accountChange)
    this.state.drafts.clear()
    this.state.profiles.clear()
    this.state.rooms = []
    this.state.queue = []
    this.state.current = ''
    this.threads.closePanel()
  }
}
