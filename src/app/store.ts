import { reactive, shallowReactive, watch } from 'vue'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { DemoClient, demoServer, demoUser } from '../demo/workspace'
import { accountDefaults, android, defaults, type AccountSettings, type Preferences } from '../domain/settings'
import type { Client, Identity, MediaKind, Server } from '../domain/model'
import { login, RocketClient } from '../rocket/client'
import { ClientError, problem } from '../rocket/errors'
import { AccountStorage, DeviceStorage } from '../storage/database'
import type { Usage } from '../storage/limits'
import { accountKey, Credentials } from '../storage/secure'
import { Workspace } from './workspace'
import { roomLink } from '../rocket/urls'
import { openExternal } from './media'
import { clearNotifications, listenNotifications, notificationPermission, notify } from './notifications'

export interface Profile {
  identity: Identity
  status: 'active' | 'locked' | 'hidden'
  room: string
  settings: AccountSettings
}
export type CreationDialog = 'create' | 'team' | 'teamChannel' | 'discussion'
export type Dialog = '' | 'login' | 'settings' | 'accounts' | CreationDialog | 'directory' | 'status' | 'logout' | 'invite' | 'shortcuts' | 'encryption'
export type SettingsTab = 'general' | 'notifications' | 'storage' | 'queue' | 'accounts'
const registry = 'rcclient.accounts.v1'
const localSettings = 'rcclient.preferences.v1'

function read<T>(key: string, initial: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) as T : initial
  } catch { return initial }
}

function readSettings() {
  const saved = read<Partial<Preferences>>(localSettings, {})
  const settings = defaults()
  const loading = { ...settings.loading }
  for (const key of Object.keys(loading) as (keyof typeof loading)[]) {
    loading[key] = { ...loading[key], ...saved.loading?.[key] }
  }
  return { ...settings, ...saved, loading }
}

export class ClientApp {
  readonly preferences = reactive(readSettings())
  readonly db = new DeviceStorage()
  readonly profiles = reactive<Profile[]>([])
  readonly sessions = shallowReactive(new Map<string, Workspace>())
  readonly ui = reactive({
    selected: '', initializing: true, signingOut: false, trayAvailable: false, dialog: '' as Dialog, tab: 'general' as SettingsTab,
    target: '', parentMessage: '', mobileRoom: false, toast: '', showSearch: false, usage: [] as Usage[],
    compact: window.matchMedia('(max-width: 760px)').matches,
    cacheVersion: 0,
  })
  private noticeTimer?: ReturnType<typeof setTimeout>
  private trimTimer?: ReturnType<typeof setTimeout>
  private storeReady = false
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
      this.save(localSettings, value)
      this.scheduleTrim()
    })
    watch(this.profiles, () => this.persist(), { deep: true })
    if (android && isTauri()) {
      const requested = () => [...this.sessions.values()].some(ws =>
        !ws.demo && ws.settings.notifications && ws.settings.background)
      watch(requested, async enable => {
        try {
          if (enable && !await notificationPermission(false)) throw new Error()
          if (requested() === enable) await invoke('device_background', { enable })
        } catch {
          if (!enable) return
          for (const ws of this.sessions.values()) ws.settings.background = false
          this.notice('Android не разрешил фоновое подключение. Проверьте разрешения приложения.')
        }
      })
    }
  }

  private save(key: string, value: unknown) {
    try { localStorage.setItem(key, JSON.stringify(value)) }
    catch { this.notice('Не удалось сохранить настройки устройства.') }
  }

  private async setupTray() {
    this.ui.trayAvailable = await invoke<boolean>('tray_available').catch(() => false)
    if (!this.ui.trayAvailable) return
    const enabled = () => this.preferences.closeToTray && this.sessions.size > 0
    const count = () => enabled() ? [...this.sessions.values()].reduce((total, ws) => total + ws.unread, 0) : 0
    watch([enabled, count], async ([show, unread]) => {
      try {
        await invoke('configure_tray', { enabled: show, unread: Math.min(999999, Math.max(0, Math.trunc(unread))) })
      } catch {
        this.preferences.closeToTray = false
        this.notice('Системный значок недоступен. При закрытии окна приложение завершит работу.')
      }
    }, { immediate: true })
  }

  persist() {
    if (!this.storeReady) return
    const snapshot = {
      selected: this.ui.selected,
      accounts: this.profiles.filter(profile => profile.identity.key !== 'demo').map(p => ({
        ...p, identity: { ...p.identity, user: { ...p.identity.user, statusText: undefined } },
      })),
    }
    return this.db.saveRegistry(JSON.stringify(snapshot)).then(() => {
      try { localStorage.removeItem(registry) } catch { /* IndexedDB is authoritative. */ }
    }, () => this.save(registry, snapshot))
  }

  notice(message: string) {
    clearTimeout(this.noticeTimer)
    this.ui.toast = message
    this.noticeTimer = setTimeout(() => { this.ui.toast = '' }, 5200)
  }

  async init() {
    let stored = read<{ selected?: string; accounts?: Profile[] }>(registry, {})
    try {
      const saved = await this.db.registry()
      if (saved) stored = JSON.parse(saved) ?? {}
    } catch { this.notice('Список аккаунтов на устройстве недоступен.') }
    if (Array.isArray(stored.accounts)) for (const p of stored.accounts) {
      try {
        const { key, user, server } = p.identity
        if (!user.id || await accountKey(server.url, user.id) !== key || this.profile(key)) continue
        this.profiles.push({ ...p, settings: { ...accountDefaults(), ...p.settings } })
      } catch { continue }
    }
    this.ui.selected = this.accounts.find(p => p.identity.key === stored.selected)?.identity.key ?? this.accounts[0]?.identity.key ?? ''
    this.storeReady = true
    if (this.profiles.length) await this.db.trim(this.preferences).catch(() => this.notice('Кэш устройства недоступен.'))
    await Promise.all(this.accounts.map(p => this.restore(p)))
    this.ui.initializing = false
    if (!android && isTauri()) void this.setupTray()
    this.persist()
    const narrow = window.matchMedia('(max-width: 760px)')
    narrow.addEventListener('change', () => { this.ui.compact = narrow.matches })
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
      if (android) this.notice('Android не подключил обработчик уведомлений.')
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
      saved: () => { profile.room = ws.state.current; this.persist() },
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
    void clearNotifications(key).catch(() => undefined)
    void new Credentials(key).saveToken(null).catch(() => this.notice('Не удалось очистить токен в хранилище ОС.'))
    this.persist()
  }

  async authenticate(server: Server, username: string, password: string, code?: string) {
    const target = this.target
    const { auth, user, preference, client } = await login(server, username, password, code)
    const key = await accountKey(server.url, user.id)
    if (target && target.identity.key !== key) {
      await client.logout().catch(() => undefined)
      throw new ClientError('denied', 'Вы вошли под другим пользователем. Для нового аккаунта выберите «Добавить аккаунт».')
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
      this.notice('Хранилище ОС недоступно. Эта сессия и новые сообщения не сохранятся на устройстве.')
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
    this.persist()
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
      if (!room) throw new ClientError('denied', 'Комната по этой ссылке недоступна текущему аккаунту.')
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
        throw new ClientError('storage', 'Хранилище ОС не удалило токен. Проверьте доступ и повторите выход.')
      })
    }
    ws?.stop()
    profile.status = 'hidden'
    this.sessions.delete(key)
    if (ws && !ws.demo) void ws.client.logout().catch(() => this.notice('Локальный выход выполнен. Сервер не подтвердил завершение сессии.'))
    const cleared = clearNotifications(key).catch(() => undefined)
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
      this.notice('Выход выполнен, но удалить все данные не удалось. Проверьте хранилище устройства.')
    } finally { this.ui.signingOut = false }
  }

  async measure() {
    try { this.ui.usage = await this.db.usage() }
    catch { this.notice('Не удалось измерить размер кэша.') }
  }

  scheduleTrim() {
    if (this.trimTimer) return
    this.trimTimer = setTimeout(async () => {
      this.trimTimer = undefined
      await this.db.trim(this.preferences).catch(() => this.notice('Не удалось применить лимиты кэша.'))
      if (this.ui.dialog === 'settings') await this.measure()
    }, 1400)
  }

  async clear(kind: 'history' | 'media' | MediaKind, key?: string) {
    const workspaces = [...this.sessions.values()].filter(ws => !ws.demo && (!key || ws.key === key))
    if (kind === 'history') {
      for (const ws of workspaces) {
        ws.feeds.clear()
        ws.closePanel()
        for (const room of ws.state.rooms) room.lastText = ''
      }
    }
    await this.db.clear(kind, key)
    this.ui.cacheVersion++
    await this.measure()
    this.notice('Кэш очищен')
  }

  async attempt(work: () => Promise<void>) {
    try { await work() } catch (error) { this.notice(problem(error).message) }
  }
}

export const app = new ClientApp()
