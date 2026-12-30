import { language } from '../i18n'
import type { TextKey } from '../i18n/catalog'
import { reactive, shallowReactive, watch } from 'vue'
import { android, device, isTauri } from '../platform/device'
import { roomPreview } from '../domain/history'
import { confirmHiding } from '../domain/chat-preferences'
import { canMarkRead, hasUnread } from '../domain/room-list'
import { combineBadges, type UnreadBadge } from '../domain/room-tools'
import { accountDefaults } from '../domain/settings'
import type { Client, MediaKind, Room, Server, User } from '../domain/model'
import type { Handoff } from '../domain/external'
import { Access } from '../rocket/entry'
import { invitation } from '../domain/entry'
import { login, session, RocketClient, inspectServer, requestEmailCode } from '../rocket/client'
import { ClientError, problem } from '../domain/errors'
import { AccountStorage, DeviceStorage } from '../storage/database'
import type { Usage } from '../storage/limits'
import { accountKey, Credentials } from '../storage/secure'
import { Workspace } from './sessions/workspace'
import { roomLink } from '../domain/urls'
import { openExternal } from '../platform/files'
import { clearNotifications, listenNotifications, notificationPermission, notify, notifyNewRoom, restoreNotifications, syncNotifications } from './sessions/notifications'

import { AccountRegistry, type Profile } from '../storage/registry'
import { applicationUpdates } from './updates'
import { loadPreferences, restorePreferences, savePreferences } from '../storage/preferences'
import { nativeRecords } from '../platform/records'
import { invalidateDownloads } from './messages/media'
export type CreationDialog = 'create' | 'team' | 'teamChannel' | 'discussion'
export type Dialog = '' | 'login' | 'settings' | 'accounts' | CreationDialog | 'directory' | 'person' | 'profile' | 'status' | 'logout' | 'invite' | 'shortcuts' | 'calendar' | 'admin' | 'support' | 'phone' | 'announcements' | 'hideRoom' | 'readAll' | 'encryption'
export type SettingsTab = 'general' | 'notifications' | 'storage' | 'queue' | 'accounts' | 'security'

export class ClientApp {
  access(server: Server) { return new Access(server) }
  readonly inspectServer = inspectServer
  readonly requestEmailCode = requestEmailCode
  readonly preferences = reactive(loadPreferences(android))
  readonly updates = applicationUpdates(this.preferences, () => this.notice('settings.updateAvailable'))
  readonly db = new DeviceStorage()
  readonly profiles = reactive<Profile[]>([])
  readonly sessions = shallowReactive(new Map<string, Workspace>())
  readonly ui = reactive({
    selected: '', initializing: true, signingOut: false, trayAvailable: false, dialog: '' as Dialog, tab: 'general' as SettingsTab,
    invite: undefined as { token: string; key: string } | undefined,
    person: undefined as { user: User; rid: string; banned: boolean } | undefined,
    target: '', hideTarget: '', supportRoom: '', parentMessage: '', directoryQuery: '', mobileRoom: false, toast: '' as TextKey | '', showSearch: false, usage: [] as Usage[],
    compact: false,
    cacheVersion: 0, readTargets: [] as string[],
  })
  private noticeTimer?: ReturnType<typeof setTimeout>
  private trimTimer?: ReturnType<typeof setTimeout>
  private readonly registry = new AccountRegistry(this.db, text => this.notice(text))
  private readonly starts = new WeakMap<Workspace, Promise<void>>()

  get active() { return this.sessions.get(this.ui.selected) }
  get unread() { return [...this.sessions.values()].reduce<UnreadBadge>((total, ws) => combineBadges(total, ws.unread), 0) }
  get accounts() { return this.profiles.filter(profile => profile.status !== 'hidden') }
  get selected() { return this.profile(this.ui.selected) }
  get target() { return this.profile(this.ui.target) }
  get groups() {
    const servers = new Map<string, Profile[]>()
    for (const profile of this.accounts) {
      const url = profile.identity.server.url
      const group = servers.get(url) ?? []
      group.push(profile)
      servers.set(url, group)
    }
    return [...servers.values()]
  }

  profile(id: string) { return this.profiles.find(p => p.identity.key === id) }

  constructor() {
    watch(this.preferences, value => {
      void savePreferences(value).catch(() => this.notice('errors.saveSettings'))
      this.scheduleTrim()
    })
    watch(this.profiles, () => this.persist(), { deep: true })
    if (android && isTauri()) {
      const requested = () => [...this.sessions.values()].some(ws =>
        ws.settings.notifications && ws.settings.background)
      watch([requested, language], async ([enable, currentLanguage]) => {
        try {
          if (enable && !await notificationPermission(false)) throw new Error()
          if (requested() === enable && language.value === currentLanguage) await device.background(enable)
        } catch {
          if (!enable) return
          for (const ws of this.sessions.values()) ws.settings.background = false
          this.notice('errors.noBackground')
        }
      })
    }
  }

  private async setupTray() {
    this.ui.trayAvailable = await device.trayAvailable().catch(() => false)
    if (!this.ui.trayAvailable) return
    const enabled = () => this.preferences.closeToTray && this.sessions.size > 0
    const count = () => enabled() ? this.unread : 0
    watch([enabled, count, language], async ([show, unread]) => {
      try {
        await device.configureTray(show, unread)
      } catch {
        this.preferences.closeToTray = false
        this.notice('errors.noTray')
      }
    }, { immediate: true })
  }

  persist() { return this.registry.save(this.ui.selected, this.profiles) }

  private persistLater() {
    void this.persist().catch(() => this.notice('errors.saveAccounts'))
  }

  notice(message: TextKey) {
    clearTimeout(this.noticeTimer)
    this.ui.toast = message
    this.noticeTimer = setTimeout(() => { this.ui.toast = '' }, 5200)
  }

  async init() {
    if (nativeRecords) {
      try { Object.assign(this.preferences, await restorePreferences()) }
      catch { this.notice('errors.saveSettings') }
    }
    const stored = await this.registry.load()
    this.profiles.push(...stored.accounts)
    this.ui.selected = this.accounts.find(p => p.identity.key === stored.selected)?.identity.key ?? this.accounts[0]?.identity.key ?? ''
    if (this.profiles.length) await this.db.trim(this.preferences).catch(() => this.notice('errors.cacheUnavailable'))
    await Promise.all(this.accounts.map(p => this.restore(p)))
    this.ui.initializing = false
    if (!android && isTauri()) void this.setupTray()
    this.persistLater()
    const refresh = () => { for (const ws of this.sessions.values()) void ws.reconnect() }
    window.addEventListener('online', refresh)
    // The device may lose internet access while an intranet workspace is still reachable.
    window.addEventListener('offline', refresh)
    document.addEventListener('visibilitychange', () => { if (!document.hidden) for (const ws of this.sessions.values()) ws.resume() })
    void listenNotifications(key => this.sessions.get(key), async target => {
      const ws = this.sessions.get(target.key)
      if (!ws || ws.closedSession || ws.identity.required) return
      await this.starts.get(ws)
      if (this.sessions.get(target.key) !== ws || ws.closedSession || ws.identity.required) return
      if (target.temporary === 'calendar') {
        if (ws.state.reminder?.id !== target.id || !ws.client.calendar) return
        this.select(target.key)
        this.dialog('calendar', target.key)
        return
      }
      await ws.run(async () => {
        if (!ws.online) await ws.reconnect()
        if (!ws.online) throw new ClientError('offline')
        await ws.refreshRooms()
        if (this.sessions.get(target.key) !== ws || !ws.findRoom(target.rid)) throw new ClientError('denied')
        this.select(target.key)
        this.ui.mobileRoom = true
        await ws.openTarget(target.rid, target.id, true)
      })
    }).catch(() => {
      this.notice('errors.notificationHandler')
    })
  }

  private async restore(profile: Profile) {
    if (profile.status !== 'active') return
    const { user, server, key } = profile.identity
    try {
      const credentials = new Credentials(key)
      const auth = await credentials.token(user.id)
      if (!auth) { profile.status = 'locked'; return }
      const disk = new AccountStorage(this.db, key, await credentials.encryptionKey(false))
      this.mount(profile, new RocketClient(server, auth, user), disk)
    } catch { profile.status = 'locked' }
  }

  private mount(profile: Profile, client: Client, disk?: AccountStorage, authenticated = false) {
    const { key } = profile.identity
    this.sessions.get(key)?.stop()
    const ws = new Workspace({
      identity: profile.identity, client, disk, preferences: this.preferences, settings: profile.settings,
      notice: text => this.notice(text),
      saved: () => { profile.room = ws.state.current; this.persistLater() },
      expired: () => this.expire(key),
      storageChanged: () => this.scheduleTrim(),
      updateNotices: (rid, update) => syncNotifications(ws, rid, update),
      newRoom: rid => notifyNewRoom(ws, rid),
      notify: event => {
        if (ws.account.preferences.muteFocusedConversations && this.active === ws && ws.state.current === event.rid && !document.hidden && document.hasFocus() && (!this.ui.compact || this.ui.mobileRoom)) return
        void notify(ws, event).catch(() => undefined)
      },
    })
    this.sessions.set(key, ws)
    this.starts.set(ws, restoreNotifications(ws).then(() => {
      if (!ws.closedSession) return ws.start(profile.room, authenticated)
    }).then(() => {
      if (ws === this.active && ws.online && !ws.identity.required && !this.ui.dialog && !this.ui.invite &&
        ws.server.setup === 'in_progress' && ws.user.roles?.includes('admin')) this.dialog('admin', ws.key)
    }).catch(error => ws.error(error)))
  }

  private expire(key: string) {
    const profile = this.profile(key)
    const ws = this.sessions.get(key)
    if (!profile || !ws) return
    ws.stop()
    profile.status = 'locked'
    this.sessions.delete(key)
    if (key === this.ui.selected) this.ui.dialog = ''
    void clearNotifications(key, ws.disk).catch(() => this.notice('errors.cleanup'))
    void new Credentials(key).saveToken(null).catch(() => this.notice('errors.clearToken'))
    this.persistLater()
  }

  async authenticate(server: Server, username: string, password: string, code?: string, invite?: string) {
    const target = this.target
    await this.complete(server, await login(server, username, password, code), target, invite)
  }

  async resetPassword(server: Server, token: string, password: string) {
    const target = this.target
    const auth = await this.access(server).reset(token, password)
    await this.complete(server, await session(server, auth), target)
  }

  async externalLogin(server: Server, grant: Handoff, invite?: string, otp?: string) {
    const target = this.target
    const { redeem } = await import('../rocket/external')
    // A resume token can belong to a session that was already active before the window opened.
    const owned = grant.kind !== 'resume'
    const result = await session(server, await redeem(server.url, grant, otp), undefined, owned)
    let pending = true
    return {
      user: result.user,
      cancel: () => {
        if (pending && owned) void result.client.logout().catch(() => undefined)
        pending = false
      },
      confirm: async () => {
        if (!pending) throw new ClientError('cancel')
        pending = false
        await this.complete(server, result, target, invite, owned)
      },
    }
  }

  async signInProviders(server: Server) {
    return (await import('../rocket/external')).providers(server.url)
  }

  private async complete(server: Server, result: Awaited<ReturnType<typeof login>>, target?: Profile, invite?: string, owned = true) {
    const { auth, user, preference, required, client } = result
    const key = await accountKey(server.url, user.id)
    if (target && target.identity.key !== key) {
      if (owned) await client.logout().catch(() => undefined)
      throw new ClientError('denied', 'errors.wrongAccount')
    }
    if (this.sessions.has(key)) {
      if (owned) await client.logout().catch(() => undefined)
      this.select(key)
      if (invite) this.ui.invite = { key, token: invite }
      return
    }
    const identity = { key, server, user, preference, required }
    const previous = this.profile(key)
    let disk: AccountStorage | undefined
    const creds = new Credentials(key)
    try {
      const hasData = (await this.db.entries(key)).some(item => item.kind !== 'media' && item.kind !== 'copy')
      const secret = isTauri() ? await creds.encryptionKey(!hasData) : await this.db.previewKey(key)
      await creds.saveToken(auth.token)
      disk = new AccountStorage(this.db, key, secret)
    } catch {
      this.notice('errors.noVault')
    }
    if (previous) Object.assign(previous, { identity, status: 'active' })
    else this.profiles.push({ identity, status: 'active', room: '', settings: accountDefaults() })
    this.mount(this.profile(key)!, client, disk, true)
    this.select(key)
    if (invite) this.ui.invite = { key, token: invite }
    await this.persist()
  }

  select(key: string) {
    if (!this.profile(key) || this.profile(key)?.status === 'hidden') return
    if (this.active && this.active.key !== key) this.active.state.plainConsent = undefined
    this.ui.invite = undefined
    this.ui.selected = key
    this.ui.mobileRoom = false
    this.ui.dialog = ''
    this.ui.target = ''
    this.persistLater()
  }

  async openRoom(rid: string) {
    const ws = this.active
    if (!ws) return
    this.ui.mobileRoom = true
    this.ui.dialog = ''
    await ws.openRoom(rid)
  }

  async acceptInvite(ws: Workspace, token: string) {
    await this.starts.get(ws)
    if (!ws.client.acceptInvite || ws !== this.active || ws.closedSession || ws.identity.required) throw new ClientError('denied')
    if (!ws.online) throw new ClientError('offline')
    const rid = await ws.client.acceptInvite(token)
    if (ws.closedSession) return
    if (this.ui.invite?.token === token && this.ui.invite.key === ws.key) this.ui.invite = undefined
    await ws.refreshRooms()
    if (ws === this.active && !ws.closedSession && ws.findRoom(rid)) await this.openRoom(rid)
  }

  async follow(ws: Workspace, href: string) {
    const token = invitation(ws.server.url, href)
    if (token && this.active === ws && !ws.closedSession) {
      this.ui.invite = { token, key: ws.key }
      return
    }
    const target = roomLink(ws.server.url, href)
    if (!target) return openExternal(href)
    if (this.active !== ws || ws.closedSession) return
    await ws.run(async () => {
      if (ws.online) await ws.refreshRooms()
      if (this.active !== ws || ws.closedSession) return
      const room = ws.state.rooms.find(r => r.type === target.type &&
        (r.name === target.name || (r.type === 'd' || r.type === 'l') && r.id === target.name))
      if (!room) throw new ClientError('denied', 'errors.linkDenied')
      this.ui.mobileRoom = true
      await ws.openTarget(room.id, target.id)
    })
  }

  hideRoom(room: Room) {
    const ws = this.active
    if (!ws?.online || ws.findRoom(room.id) !== room || room.type === 'l') return
    if (!confirmHiding(ws.account.preferences)) {
      void ws.run(() => ws.rooms.hide(room))
      return
    }
    this.dialog('hideRoom', ws.key)
    this.ui.hideTarget = room.id
  }

  confirmRead(rooms: Room[]) {
    const ws = this.active
    if (!ws?.online) return
    const targets = rooms.filter(room => hasUnread(room) && canMarkRead(room) && ws.findRoom(room.id))
    if (!targets.length) { this.notice('rooms.noneToRead'); return }
    this.ui.readTargets = targets.map(room => room.id)
    this.dialog('readAll', ws.key)
  }

  browseChannel(name: string) {
    this.dialog('directory')
    this.ui.directoryQuery = name
  }

  showPerson(user: User, banned = false) {
    const ws = this.active
    if (!ws?.room || !user.username || ws.identity.required) return
    this.ui.person = { user: { ...user }, rid: ws.room.id, banned }
    this.dialog('person', ws.key)
  }

  support(rid = '') {
    const ws = this.active
    if (!ws?.supportSections.length || (rid && !ws.management.allowed('view-l-room'))) return
    this.dialog('support', ws.key)
    this.ui.supportRoom = rid
  }

  dialog(kind: Dialog, target = '', parentMessage = '') {
    this.ui.supportRoom = ''
    this.ui.hideTarget = ''
    if (kind !== 'person') this.ui.person = undefined
    if (kind !== 'readAll') this.ui.readTargets = []
    this.ui.dialog = kind
    this.ui.directoryQuery = ''
    this.ui.target = target
    this.ui.parentMessage = parentMessage
  }

  settings() {
    this.ui.tab = 'general'
    this.dialog('settings')
    void this.measure()
  }

  async logout(key: string, remove: boolean, reset: boolean, deleted = false) {
    if (this.ui.invite?.key === key) this.ui.invite = undefined
    const profile = this.profile(key)
    if (!profile) return
    const ws = this.sessions.get(key)
    await new Credentials(key).saveToken(null).catch(() => {
      throw new ClientError('storage', 'errors.removeToken')
    })
    ws?.stop()
    profile.status = 'hidden'
    this.sessions.delete(key)
    if (ws && !deleted) void ws.client.logout().catch(() => this.notice('errors.offlineLogout'))
    const cleared = clearNotifications(key, ws?.disk).catch(() => this.notice('errors.cleanup'))
    if (reset) profile.settings = accountDefaults()
    if (this.ui.selected === key) this.ui.selected = this.accounts[0]?.identity.key ?? ''
    this.ui.signingOut = true
    this.ui.mobileRoom = false
    this.ui.dialog = ''
    this.ui.target = ''
    try {
      await Promise.all([cleared, this.persist()])
      if (remove) {
        profile.room = ''
        await this.db.clear('account', key)
        await new Credentials(key).removeKey()
      }
      if (remove && reset) this.profiles.splice(this.profiles.indexOf(profile), 1)
      await this.persist()
      await this.measure()
    } catch {
      this.notice('errors.cleanup')
    } finally { this.ui.signingOut = false }
  }

  async measure() {
    try { this.ui.usage = await this.db.usage() }
    catch { this.notice('errors.measure') }
  }

  scheduleTrim() {
    if (this.trimTimer) return
    this.trimTimer = setTimeout(async () => {
      this.trimTimer = undefined
      await this.db.trim(this.preferences).catch(() => this.notice('errors.applyLimits'))
      if (this.ui.dialog === 'settings') await this.measure()
    }, 1400)
  }

  async clear(kind: 'history' | 'media' | MediaKind, key?: string) {
    const workspaces = [...this.sessions.values()].filter(ws => !key || ws.key === key)
    if (kind === 'history') {
      for (const ws of workspaces) {
        ws.emojis.clearRecent(false)
        ws.feeds.clear()
        ws.threads.closePanel()
        for (const room of ws.state.rooms) Object.assign(room, roomPreview())
      }
    }
    if (kind !== 'history') for (const ws of workspaces) invalidateDownloads(ws, kind)
    await this.db.clear(kind, key)
    this.ui.cacheVersion++
    await this.measure()
    this.notice('storage.cleared')
  }

  async attempt(work: () => Promise<void>) {
    try { await work() } catch (error) { this.notice(problem(error).key) }
  }
}
