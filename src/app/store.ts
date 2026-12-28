import { language } from '../i18n'
import type { TextKey } from '../i18n/catalog'
import { reactive, shallowReactive, watch } from 'vue'
import { android, device, isTauri, windows } from '../platform/device'
import { DemoClient, demoServer, demoUser } from '../demo/workspace'
import { accountDefaults } from '../domain/settings'
import type { Client, MediaKind, Server } from '../domain/model'
import { login, RocketClient, inspectServer, requestEmailCode } from '../rocket/client'
import { ClientError, problem } from '../domain/errors'
import { AccountStorage, DeviceStorage } from '../storage/database'
import type { Usage } from '../storage/limits'
import { accountKey, Credentials } from '../storage/secure'
import { Workspace } from './sessions/workspace'
import { roomLink } from '../domain/urls'
import { openExternal } from '../platform/files'
import { clearNotifications, listenNotifications, notificationPermission, notify } from './sessions/notifications'

import { AccountRegistry, type Profile } from '../storage/registry'
import { applicationUpdates } from './updates'
import { loadPreferences, preferencesKey } from '../storage/preferences'
import { invalidateDownloads } from './messages/media'
export type CreationDialog = 'create' | 'team' | 'teamChannel' | 'discussion'
export type Dialog = '' | 'login' | 'settings' | 'accounts' | CreationDialog | 'directory' | 'status' | 'logout' | 'invite' | 'shortcuts' | 'encryption'
export type SettingsTab = 'general' | 'notifications' | 'storage' | 'queue' | 'accounts'

export class ClientApp {
  readonly inspectServer = inspectServer
  readonly requestEmailCode = requestEmailCode
  readonly preferences = reactive(loadPreferences(android))
  readonly updates = applicationUpdates(this.preferences, () => this.notice('settings.updateAvailable'))
  readonly db = new DeviceStorage()
  readonly profiles = reactive<Profile[]>([])
  readonly sessions = shallowReactive(new Map<string, Workspace>())
  readonly ui = reactive({
    selected: '', initializing: true, signingOut: false, trayAvailable: false, dialog: '' as Dialog, tab: 'general' as SettingsTab,
    target: '', parentMessage: '', mobileRoom: false, toast: '' as TextKey | '', showSearch: false, usage: [] as Usage[],
    compact: false,
    cacheVersion: 0,
  })
  private noticeTimer?: ReturnType<typeof setTimeout>
  private trimTimer?: ReturnType<typeof setTimeout>
  private readonly registry = new AccountRegistry(this.db, text => this.notice(text))
  private readonly starts = new WeakMap<Workspace, Promise<void>>()

  get active() { return this.sessions.get(this.ui.selected) }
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
      this.save(preferencesKey, { ...value, version: 2 })
      this.scheduleTrim()
    })
    watch(this.profiles, () => this.persist(), { deep: true })
    if (android && isTauri()) {
      const requested = () => [...this.sessions.values()].some(ws =>
        !ws.demo && ws.settings.notifications && ws.settings.background)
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

  private save(key: string, value: unknown) {
    try { localStorage.setItem(key, JSON.stringify(value)) }
    catch { this.notice('errors.saveSettings') }
  }

  private async setupTray() {
    this.ui.trayAvailable = await device.trayAvailable().catch(() => false)
    if (!this.ui.trayAvailable) return
    const enabled = () => this.preferences.closeToTray && this.sessions.size > 0
    const count = () => enabled() ? [...this.sessions.values()].reduce((total, ws) => total + ws.unread, 0) : 0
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
    const stored = await this.registry.load()
    this.profiles.push(...stored.accounts)
    this.ui.selected = this.accounts.find(p => p.identity.key === stored.selected)?.identity.key ?? this.accounts[0]?.identity.key ?? ''
    if (this.profiles.length) await this.db.trim(this.preferences).catch(() => this.notice('errors.cacheUnavailable'))
    await Promise.all(this.accounts.map(p => this.restore(p)))
    this.ui.initializing = false
    if (!android && isTauri()) void this.setupTray()
    this.persistLater()
    const refresh = () => { for (const ws of this.sessions.values()) if (!ws.demo) void ws.reconnect() }
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh() })
    void listenNotifications(key => this.sessions.get(key), async target => {
      const ws = this.sessions.get(target.key)
      if (!ws || ws.closedSession) return
      await this.starts.get(ws)
      if (this.sessions.get(target.key) !== ws || ws.closedSession) return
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
      if (android || windows) this.notice('errors.notificationHandler')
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

  private mount(profile: Profile, client: Client, disk?: AccountStorage) {
    const { key } = profile.identity
    this.sessions.get(key)?.stop()
    const ws = new Workspace({
      identity: profile.identity, client, disk, preferences: this.preferences, settings: profile.settings,
      demo: key === 'demo',
      notice: text => this.notice(text),
      saved: () => { profile.room = ws.state.current; this.persistLater() },
      expired: () => this.expire(key),
      storageChanged: () => this.scheduleTrim(),
      notify: event => {
        if (this.active === ws && ws.state.current === event.rid && !document.hidden && document.hasFocus() && (!this.ui.compact || this.ui.mobileRoom)) return
        void notify(ws, event).catch(() => undefined)
      },
    })
    this.sessions.set(key, ws)
    this.starts.set(ws, ws.start(profile.room).catch(error => ws.error(error)))
  }

  private expire(key: string) {
    const profile = this.profile(key)
    const ws = this.sessions.get(key)
    if (!profile || !ws) return
    ws.stop()
    profile.status = 'locked'
    this.sessions.delete(key)
    if (key === this.ui.selected) this.ui.dialog = ''
    void clearNotifications(key).catch(() => this.notice('errors.cleanup'))
    void new Credentials(key).saveToken(null).catch(() => this.notice('errors.clearToken'))
    this.persistLater()
  }

  async authenticate(server: Server, username: string, password: string, code?: string) {
    const target = this.target
    const { auth, user, preference, client } = await login(server, username, password, code)
    const key = await accountKey(server.url, user.id)
    if (target && target.identity.key !== key) {
      await client.logout().catch(() => undefined)
      throw new ClientError('denied', 'errors.wrongAccount')
    }
    if (this.sessions.has(key)) {
      await client.logout().catch(() => undefined)
      this.select(key)
      return
    }
    const identity = { key, server, user, preference }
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
    this.mount(this.profile(key)!, client, disk)
    this.select(key)
    await this.persist()
  }

  demo() {
    if (!this.sessions.has('demo')) {
      this.profiles.push({
        identity: { key: 'demo', server: { ...demoServer }, user: { ...demoUser }, preference: 'default' },
        status: 'active', room: 'design', settings: accountDefaults(),
      })
      this.mount(this.profile('demo')!, new DemoClient())
    }
    this.select('demo')
  }

  select(key: string) {
    if (!this.profile(key) || this.profile(key)?.status === 'hidden') return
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

  async follow(ws: Workspace, href: string) {
    const target = roomLink(ws.server.url, href)
    if (!target) return openExternal(href)
    if (this.active !== ws || ws.closedSession) return
    await ws.run(async () => {
      if (ws.online && !ws.demo) await ws.refreshRooms()
      if (this.active !== ws || ws.closedSession) return
      const room = ws.state.rooms.find(r => r.type === target.type &&
        (r.name === target.name || r.type === 'd' && r.id === target.name))
      if (!room) throw new ClientError('denied', 'errors.linkDenied')
      this.ui.mobileRoom = true
      await ws.openTarget(room.id, target.id)
    })
  }

  dialog(kind: Dialog, target = '', parentMessage = '') {
    this.ui.dialog = kind
    this.ui.target = target
    this.ui.parentMessage = parentMessage
  }

  settings(tab: SettingsTab = 'general') {
    this.ui.tab = tab
    this.dialog('settings')
    void this.measure()
  }

  async logout(key: string, remove: boolean, reset: boolean) {
    const profile = this.profile(key)
    if (!profile) return
    const ws = this.sessions.get(key)
    if (key !== 'demo') {
      await new Credentials(key).saveToken(null).catch(() => {
        throw new ClientError('storage', 'errors.removeToken')
      })
    }
    ws?.stop()
    profile.status = 'hidden'
    this.sessions.delete(key)
    if (ws && !ws.demo) void ws.client.logout().catch(() => this.notice('errors.offlineLogout'))
    const cleared = clearNotifications(key).catch(() => this.notice('errors.cleanup'))
    if (reset) profile.settings = accountDefaults()
    if (this.ui.selected === key) this.ui.selected = this.accounts[0]?.identity.key ?? ''
    this.ui.signingOut = true
    this.ui.mobileRoom = false
    this.ui.dialog = ''
    this.ui.target = ''
    try {
      await Promise.all([cleared, this.persist()])
      if (remove && key !== 'demo') {
        profile.room = ''
        await this.db.clear('account', key)
        await new Credentials(key).removeKey()
      }
      if (key === 'demo' || remove && reset) this.profiles.splice(this.profiles.indexOf(profile), 1)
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
    const workspaces = [...this.sessions.values()].filter(ws => !ws.demo && (!key || ws.key === key))
    if (kind === 'history') {
      for (const ws of workspaces) {
        ws.feeds.clear()
        ws.threads.closePanel()
        for (const room of ws.state.rooms) room.lastText = ''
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
