import { Announcements, personalAnnouncements } from './announcements'
import { Calendar } from './calendar'
import { PhoneDirectory } from './phone'
import { CardActions } from './interactions'
import { point, type Point } from '../domain/location'
import type { ChatPreferences } from '../domain/chat-preferences'
import { decodePreferences, preferenceSettings } from './preferences'
import type { MemberFilter } from '../domain/members'
import { RoomMembersApi } from './members'
import { RoomDirectory } from './directory'
import { AccountSecurity, securityKeys } from './security'
import { MessageToolsApi } from './message-tools'
import { RoleDirectory } from './role-directory'
import { RoomToolsApi } from './room-tools'
import { OwnProfileApi } from './profile'
import { features } from './features'
import type { AssetLoad, Auth, Client, Collection, DirectoryScope, DirectorySort, FileFilter, HistoryPage, HistoryQuery, Message, Outgoing, Page, Presence, RelatedKind, Room, RoomCreation, Server, ThreadFilter, ThreadPreference, User } from '../domain/model'
import { array, decodeCustomEmojis, decodeMe, decodeMessage, decodeMessages, decodeRooms, decodeServer, decodeUser, object, preference, required, rows, string, time, type Json } from './decode'
import { attachmentMode, newId } from '../domain/history'
import { sharedMentions } from '../domain/mentions'
import { ClientError } from '../domain/errors'
import { encryptFile, fileInfo, fileMessage } from './encryption/files'
import { Keychain } from './encryption/session'
import { connectStream, type RocketStream } from './realtime'
import { publicSettings } from './public-settings'
import { Transport } from './transport'

export const pageSize = 50
const publicKeys = [
  'Accounts_AllowEmailNotifications',
  'API_Embed',
  'Show_Setup_Wizard', 'Accounts_AllowAnonymousRead', 'Accounts_RegistrationForm', 'Accounts_ManuallyApproveNewUsers',
  'Accounts_RequireNameForSignUp', 'Accounts_RequirePasswordConfirmation', 'Accounts_PasswordReset', 'Accounts_EmailVerification',
  ...preferenceSettings, 'Accounts_AllowFeaturePreview', 'UI_DisplayRoles', 'UI_Use_Real_Name', 'Katex_Enabled', 'Katex_Parenthesis_Syntax', 'Katex_Dollar_Syntax',
  'Hide_System_Messages', 'RetentionPolicy_Enabled', 'Message_GroupingPeriod', 'HexColorPreview_Enabled', 'SlackBridge_Enabled',
  'AutoTranslate_Enabled',
  'Livechat_request_comment_when_closing_conversation', 'Livechat_transcript_send_always',
  'Livechat_enable_business_hours', 'Omnichannel_enable_department_removal', 'Livechat_enabled', 'Accounts_StatusVisibility_Admin_Enabled', 'Accounts_UserStatus_Enabled',
  ...securityKeys, 'DirectMesssage_maxUsers', 'Message_AllowDirectMessagesToYourself',
  'FileUpload_Enabled', 'FileUpload_Enabled_Direct', 'FileUpload_MediaTypeWhiteList', 'FileUpload_MediaTypeBlackList',
  'Message_AudioRecorderEnabled', 'Message_VideoRecorderEnabled', 'Message_AllowDeleting', 'Message_AllowEditing',
  'Message_AllowDeleting_BlockDeleteInMinutes', 'Message_AllowEditing_BlockEditInMinutes', 'Message_AllowStarring', 'Message_AllowPinning',
  'MapView_Enabled', 'Site_Name', 'Accounts_ShowFormLogin', 'Threads_enabled', 'Discussion_enabled', 'Message_MaxAllowedSize', 'Message_AllowConvertLongMessagesToAttachment',
  'FileUpload_MaxFileSize', 'Accounts_Default_User_Preferences_alsoSendThreadToChannel',
  'E2E_Enable', 'E2E_Enabled_Default_PrivateRooms', 'E2E_Force_Encryption_For_Private_Rooms', 'E2E_Enable_Encrypt_Files',
  'E2E_Allow_Unencrypted_Messages', 'E2E_Enabled_Mentions',
]
const apiGroup = (room: Pick<Room, 'type'>) => ({ c: 'channels', p: 'groups', d: 'dm', l: 'channels' })[room.type]
const iso = (value: number) => new Date(value).toISOString()
const segment = encodeURIComponent
const more = (data: Json, length: number, offset = 0) =>
  typeof data.total === 'number' ? length > 0 && data.total > offset + length : length >= pageSize

export async function inspectServer(url: string) {
  const api = new Transport(url)
  const info = await api.get('info')
  required(info.version)
  return decodeServer(api.server, info, await publicSettings(api, publicKeys))
}

export async function requestEmailCode(server: Server, username: string) {
  if (!server.loginForm || !username.trim()) throw new ClientError('login')
  await new Transport(server.url).post('users.2fa.sendEmailCode', { emailOrUsername: username.trim() })
}

export async function login(server: Server, username: string, password: string, code?: string) {
  if (!server.loginForm) throw new ClientError('unsupported', 'errors.noPassword')
  const response = await new Transport(server.url).post('login', {
    user: username.trim(), password, ...(code ? { code: code.trim() } : {}),
  })
  const data = object(response.data)
  const auth = { userId: required(data.userId), token: required(data.authToken) }
  return session(server, auth, data.me)
}

export async function session(server: Server, auth: Auth, profile?: unknown, owned = true) {
  const client = new RocketClient(server, auth)
  try {
    const me = profile ? await client.profile(object(profile)) : await client.me()
    return { client, auth, ...me }
  } catch (error) {
    if (owned) await client.logout().catch(() => undefined)
    throw error
  }
}

export class RocketClient implements Client {
  private readonly api: Transport
  private connection?: RocketStream
  private readonly directory: RoomDirectory
  readonly encryption: Keychain
  readonly people: RoomMembersApi
  readonly roomTools: RoomToolsApi
  readonly calendar: Calendar
  readonly announcements: Announcements
  readonly phone: PhoneDirectory
  readonly cards: CardActions
  readonly messageTools: MessageToolsApi
  readonly ownProfile: OwnProfileApi
  readonly security: AccountSecurity
  user?: User
  chatPreferences?: ChatPreferences
  constructor(private server: Server, private readonly auth: Auth, user?: User) {
    this.api = new Transport(server.url, auth)
    this.directory = new RoomDirectory(this.api, auth.userId)
    this.people = new RoomMembersApi(this.api, server.url)
    const roles = new RoleDirectory(this.api)
    this.roomTools = new RoomToolsApi(this.api, roles)
    this.calendar = new Calendar(this.api, auth.userId)
    this.phone = new PhoneDirectory(this.api, this.auth.userId)
    this.cards = new CardActions(this.api)
    this.announcements = new Announcements(this.api)
    this.messageTools = new MessageToolsApi(this.api, this.auth.userId)
    this.security = new AccountSecurity(this.api, auth.userId, roles)
    this.ownProfile = new OwnProfileApi(this.api, auth.userId)
    this.encryption = new Keychain(this.api, auth.userId)
    this.user = user
  }

  private statusList?: { expires: number; items: import('../domain/admin/statuses').Preset[] }

  async presets() {
    if (this.statusList && this.statusList.expires > Date.now()) return this.statusList.items
    const { Statuses } = await import('./admin/statuses')
    const source = new Statuses(this.api, () => undefined)
    const items: import('../domain/admin/statuses').Preset[] = []
    for (let offset = 0; ; ) {
      const page = await source.list('', offset)
      items.push(...page.items)
      const received = page.scanned ?? page.items.length
      offset += received
      if (!received || offset >= page.total) break
    }
    this.statusList = { expires: Date.now() + 120000, items }
    return items
  }

  async support() {
    if (!this.server.livechat) throw new ClientError('unsupported')
    const { Support } = await import('./support/service')
    return new Support(this.api, this.auth.userId)
  }

  async administration() {
    const { AdminConsole } = await import('./admin/console')
    return new AdminConsole(this.api, this.auth.userId, () => { this.statusList = undefined }, () => this.connection)
  }

  async me() { return this.profile(await this.api.get('me')) }

  async accountSnapshot() {
    const data = await this.api.get('me')
    const me = decodeMe(data, this.server)
    if (me.user.id !== this.auth.userId) throw new ClientError('expired')
    this.announcements.personal = personalAnnouncements(data.banners)
    const settings = object(data.settings)
    if (!Object.hasOwn(settings, 'preferences')) return { roles: me.user.roles }
    const preferences = decodePreferences(object(settings.preferences), this.server.chatDefaults)
    return { roles: me.user.roles, preferences, preference: me.preference }
  }

  serverTime() { return this.api.serverTime() }

  async settings() {
    const next = await inspectServer(this.server.url)
    // Do not write through the raw object backing the workspace's reactive settings.
    this.server = next
    return next
  }

  async pushInfo() {
    const data = await this.api.get('push.info')
    if (typeof data.pushGatewayEnabled !== 'boolean' || typeof data.defaultPushGateway !== 'boolean') throw new ClientError('invalid')
    return { enabled: data.pushGatewayEnabled, standard: data.defaultPushGateway }
  }

  async presence(ids: string[]) {
    if (!ids.length) return []
    const stream = this.connection
    await stream?.presenceReady()
    if (stream !== this.connection) throw new ClientError('cancel')
    return rows((await this.api.get('users.presence', { ids: ids.join(',') })).users).map(decodeUser)
  }

  async profile(data: Json) {
    const me = decodeMe(data, this.server)
    if (me.user.id !== this.auth.userId) throw new ClientError('expired')
    this.user = me.user
    this.announcements.personal = personalAnnouncements(data.banners)
    this.chatPreferences = decodePreferences(object(object(data.settings).preferences), this.server.chatDefaults)
    const required = await this.security.required(data, this.server.accountRules)
    if (required) return { ...me, required }
    try {
      const prefs = await this.api.get('users.getPreferences')
      this.chatPreferences = decodePreferences(object(prefs.preferences), this.chatPreferences)
      me.preference = preference(object(prefs.preferences).alsoSendThreadToChannel, me.preference)
    } catch (error) {
      if (error instanceof ClientError && error.reason === 'expired') throw error
    }
    return { ...me, required }
  }

  async rooms() {
    const user = this.user ?? (await this.me()).user
    const [rooms, subs] = await Promise.all([this.api.get('rooms.get'), this.api.get('subscriptions.get')])
    const source = rows(rooms.update ?? rooms.rooms)
    const subscriptions = rows(subs.update ?? subs.subscriptions)
    this.directory.index(source, subscriptions)
    const decoded = decodeRooms(source, subscriptions, user, this.server.encryption, this.server.livechat)
    await this.encryption.reconcile(decoded, source, subscriptions)
    return decoded
  }

  private messages(data: unknown, rid?: string) {
    return Promise.all(decodeMessages(data, this.auth.userId, rid).map(message => this.encryption.read(message)))
  }

  async history(room: Pick<Room, 'id' | 'type'>, before?: number, offset?: number): Promise<Page> {
    const data = await this.api.get(apiGroup(room) + '.history', {
      roomId: room.id, count: pageSize, latest: before ? iso(before) : undefined,
      inclusive: !!before, offset, showThreadMessages: !!this.chatPreferences?.showThreadsInMainChannel,
    })
    const messages = await this.messages(data.messages, room.id)
    return { messages, more: more(data, messages.length, offset) }
  }

  async historyContext(rid: string, query: HistoryQuery): Promise<HistoryPage | undefined> {
    if (!features(this.server).historyContext) return
    const params = { roomId: rid, count: pageSize, showThreadMessages: !!this.chatPreferences?.showThreadsInMainChannel }
    try {
      const target = 'lastSeen' in query ? { lastSeen: iso(query.lastSeen) } : query
      let data = await this.api.get('rooms.history', { ...params, ...target })
      if ('lastSeen' in query && data.firstUnread) {
        const first = object(data.firstUnread)
        if (first.rid !== rid) throw new ClientError('invalid')
        data = await this.api.get('rooms.history', { ...params, aroundId: required(first._id) })
      }
      const cursor = object(data.cursor)
      return {
        messages: await this.messages(data.messages, rid),
        previous: cursor.previous === null ? undefined : required(cursor.previous),
        next: cursor.next === null ? undefined : required(cursor.next),
      }
    } catch (error) {
      if (error instanceof ClientError && error.reason === 'unsupported') return
      throw error
    }
  }

  async changes(rid: string, since: number) {
    const data = await this.api.get('chat.syncMessages', { roomId: rid, lastUpdate: iso(since) })
    const result = object(data.result)
    return {
      updated: await this.messages(result.updated, rid),
      deleted: rows(result.deleted).map(item => required(item._id)),
    }
  }

  private checkedMessage(data: Json, rid?: string, id?: string): Message {
    const message = decodeMessage(data.message, this.auth.userId)
    if (rid && message.rid !== rid || id && message.id !== id) throw new ClientError('invalid')
    return message
  }

  private message(data: Json, rid?: string, id?: string): Promise<Message> {
    return this.encryption.read(this.checkedMessage(data, rid, id))
  }

  async get(id: string) {
    return this.message(await this.api.get('chat.getMessage', { msgId: id }), undefined, id)
  }

  async quoteSources(rid: string, ids: string[]) {
    const messageIds = [...new Set(ids)].slice(0, 100)
    if (!rid || !messageIds.length) return []
    const result = await this.api.post('chat.getMessages', { messageIds })
    const matching = rows(result.messages).filter(row => row.rid === rid && messageIds.includes(string(row._id)))
    return this.messages(matching, rid)
  }

  private encryptAttachment(item: Outgoing) {
    if (!item.file) throw new ClientError('invalid')
    if (!this.encryption.secure(item.rid, !!item.secure)) return false
    const mode = attachmentMode(true, this.server.encryption)
    if (item.file.withoutE2EE && mode === 'plain' && !item.text && !item.file.description && !item.file.encryption) return false
    if (!item.file.withoutE2EE && mode === 'encrypted') return true
    throw new ClientError('denied', 'errors.fileModeChanged')
  }

  private mentionFields(text: string, share?: boolean, editing = false) {
    const targets = share ? sharedMentions(text, this.server.encryption) : undefined
    if (!targets && !editing) return {}
    return { e2eMentions: { e2eUserMentions: targets?.users ?? [], e2eChannelMentions: targets?.channels ?? [] } }
  }

  async sendPoint(rid: string, { longitude, latitude }: Point, thread?: string) {
    if (!point(longitude, latitude) || !this.server.shareLocation || this.encryption.secure(rid, false)) throw new ClientError('denied')
    const message = { _id: newId(), rid, ...(thread && { tmid: thread }), location: { type: 'Point', coordinates: [longitude, latitude] } }
    return this.message(await this.api.post('chat.sendMessage', { message }), rid, message._id)
  }

  async sendPlain(rid: string, text: string, active: () => boolean, thread?: string, mirror?: boolean) {
    // A one-session exception must never become an offline job or fall back from a failed encrypted send.
    const data = await publicSettings(this.api, ['E2E_Enable', 'E2E_Allow_Unencrypted_Messages'])
    const policy = new Map(data.map(setting => [setting._id, setting.value]))
    if (policy.get('E2E_Enable') !== true || policy.get('E2E_Allow_Unencrypted_Messages') !== true || !active()) {
      throw new ClientError('denied', 'errors.changedBeforeSend')
    }
    const message = { _id: newId(), rid, msg: text, ...(thread && { tmid: thread, tshow: !!mirror }) }
    return this.message(await this.api.post('chat.sendMessage', { message }), rid, message._id)
  }

  async send(item: Outgoing) {
    const thread = item.thread ? { tmid: item.thread, ...(!item.file && { tshow: !!item.mirror }) } : {}
    if (item.file) {
      const fileId = required(item.file.uploadedId)
      const route = `rooms.mediaConfirm/${segment(item.rid)}/${segment(fileId)}`
      const fields: Json = { msg: item.text, ...thread }
      if (this.encryptAttachment(item)) {
        const { info, body } = fileMessage(item)
        const [fileContent, content] = await Promise.all([this.encryption.seal(item.rid, info), this.encryption.seal(item.rid, body)])
        Object.assign(fields, { t: 'e2e', msg: '', fileContent, content })
      } else if (item.file.description) fields.description = item.file.description
      return this.message(await this.api.post(route, fields), item.rid)
    }
    const fields = this.encryption.secure(item.rid, !!item.secure)
      ? { t: 'e2e', e2e: 'pending', content: await this.encryption.seal(item.rid, { msg: item.text }),
          ...this.mentionFields(item.text, item.shareMentions) }
      : { msg: item.text }
    const message = { _id: item.id, rid: item.rid, ...thread, ...fields }
    return this.message(await this.api.post('chat.sendMessage', { message }), item.rid, item.id)
  }

  async upload(item: Outgoing, data: Blob, progress: (percent: number) => void, signal: AbortSignal) {
    if (!item.file) throw new ClientError('invalid')
    let name = required(item.file.name)
    let content: string | undefined
    if (this.encryptAttachment(item)) {
      const sealed = await encryptFile(data, name)
      item.file.encryption = sealed.metadata
      item.file.type ||= 'application/octet-stream'
      content = JSON.stringify(await this.encryption.seal(item.rid, fileInfo(name, item.file.type, sealed.metadata, item.file.description)))
      data = sealed.file
      name = sealed.name
    }
    const res = await this.api.upload(item.rid, data, name, progress, signal, content)
    const file = object(res.file)
    const id = required(file._id)
    item.file.url = string(file.url) || `/file-upload/${segment(id)}/${segment(name)}`
    return id
  }

  saveAsset(path: string, limit: number, name: string) { return this.api.saveAsset(path, limit, name) }
  async customEmojis() {
    return decodeCustomEmojis(await this.api.get('emoji-custom.list'))
  }

  asset(path: string, limit: number, load?: AssetLoad) { return this.api.asset(path, limit, load) }

  async edit(rid: string, id: string, text: string, encrypted?: boolean, shareMentions?: boolean) {
    const fields: Json = {}
    if (this.encryption.secure(rid, encrypted)) {
      const current = this.checkedMessage(await this.api.get('chat.getMessage', { msgId: id }), rid, id)
      fields.content = await this.encryption.edit(current, text)
      Object.assign(fields, this.mentionFields(text, shareMentions, true))
    } else fields.text = text
    return this.message(await this.api.post('chat.update', { roomId: rid, msgId: id, ...fields }), rid, id)
  }

  async remove(rid: string, id: string) {
    await this.api.post('chat.delete', { roomId: rid, msgId: id })
  }

  async react(id: string, code: string, add: boolean) {
    await this.api.post('chat.react', { messageId: id, emoji: code, shouldReact: add })
  }

  async flag(id: string, kind: 'star' | 'pin' | 'follow', set: boolean) {
    if (kind === 'follow') {
      await this.api.post(set ? 'chat.followMessage' : 'chat.unfollowMessage', { mid: id })
      return
    }
    const endpoint = kind === 'star' ? (set ? 'starMessage' : 'unStarMessage') : (set ? 'pinMessage' : 'unPinMessage')
    await this.api.post('chat.' + endpoint, { messageId: id })
  }

  async read(rid: string, value: boolean, options?: { from?: string; threads?: boolean }) {
    if (value) await this.api.post('subscriptions.read', { roomId: rid, ...(options?.threads && { readThreads: true }) })
    else await this.api.post('subscriptions.unread', options?.from ? { firstUnreadMessage: { _id: options.from } } : { roomId: rid })
  }

  async hideRoom(rid: string, hidden: boolean) {
    await this.api.post(hidden ? 'rooms.hide' : 'rooms.open', { roomId: rid })
    if (!hidden) this.directory.hidden.delete(rid)
  }

  async readThread(id: string) { await this.api.post('chat.readThread', { tmid: id }) }
  async favorite(rid: string, value: boolean) { await this.api.post('rooms.favorite', { roomId: rid, favorite: value }) }

  async mute(rid: string, value: boolean) {
    await this.api.post('rooms.saveNotification', { roomId: rid, notifications: { disableNotifications: value ? '1' : '0' } })
  }

  async thread(id: string, offset: number) {
    const data = await this.api.get('chat.getThreadMessages', { tmid: id, count: pageSize, offset, sort: JSON.stringify({ ts: -1 }) })
    const messages = await this.messages(data.messages)
    return { messages, more: more(data, messages.length, offset) }
  }

  async threadContext(rid: string, thread: string, aroundId: string): Promise<HistoryPage | undefined> {
    if (!features(this.server).threadContext) return
    const data = await this.api.get('chat.getThreadMessages', { tmid: thread, aroundId, count: pageSize })
      .catch(error => {
        if (error instanceof ClientError && error.reason === 'unsupported') return undefined
        throw error
      })
    if (!data) return
    const { messages: raw, offset, total } = data
    const messages = await this.messages(raw, rid)
    if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0 ||
      typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0 ||
      messages.some(row => row.thread !== thread)) throw new ClientError('invalid')
    if (!messages.some(row => row.id === aroundId)) throw new ClientError('missing')
    // aroundId returns replies in ascending order. Anchor subsequent requests to messages, not shifting offsets.
    return {
      messages,
      previous: offset ? messages[0]?.id : undefined,
      next: offset + messages.length < total ? messages.at(-1)?.id : undefined,
    }
  }

  async list(rid: string, kind: Exclude<Collection, 'members' | 'files'>, filter: ThreadFilter, query: string, offset: number) {
    const common = { roomId: rid, count: pageSize, offset }
    const data = kind === 'threads' ? await this.api.get('chat.getThreadsList', {
      rid, type: filter === 'all' ? undefined : filter, text: query || undefined, count: pageSize, offset,
    }) : kind === 'search' ? await this.api.get('chat.search', { ...common, searchText: query })
      : await this.api.get(kind === 'pinned' ? 'chat.getPinnedMessages' : kind === 'mentions' ? 'chat.getMentionedMessages' : 'chat.getStarredMessages', common)
    const raw = rows(data.threads ?? data.messages)
    const messages = await this.messages(raw, rid)
    return {
      messages: kind === 'search' ? messages.filter(m => !m.encrypted) : messages,
      count: raw.length, more: more(data, raw.length, offset),
    }
  }

  async members(room: Room, offset: number, options?: MemberFilter) {
    const { query, group } = options ?? {}
    const endpoint = group === 'banned' ? 'rooms.bannedUsers'
      : group === 'roles' && room.type !== 'd' ? 'rooms.membersOrderedByRole' : apiGroup(room) + '.members'
    const data = await this.api.get(endpoint, {
      roomId: room.id, offset, count: pageSize, filter: group !== 'banned' && query || undefined,
      status: group === 'online' ? ['online', 'busy', 'away'] : undefined,
    })
    const members = rows(data.members ?? data.bannedUsers).map(decodeUser)
    return { members, more: more(data, members.length, offset) }
  }

  async files(room: Room, offset: number, query = '', group: FileFilter = 'all') {
    // The server interprets the name as a pattern. Search literally and keep private filenames off the wire.
    const name = !room.encrypted && query ? query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : undefined
    const typeGroup = !room.encrypted && group !== 'all' ? group : undefined
    const data = await this.api.get(apiGroup(room) + '.files', {
      roomId: room.id, offset, count: pageSize, onlyConfirmed: features(this.server).confirmedFiles || undefined,
      sort: JSON.stringify({ uploadedAt: -1 }), name, typeGroup,
    })
    const entries = rows(data.files)
    const files = await this.decodeFiles(room.id, entries)
    return { files, count: entries.length, more: more(data, entries.length, offset) }
  }

  async images(room: Room, initial: string, offset: number) {
    const count = 5
    const data = await this.api.get('rooms.images', { roomId: room.id, startingFromId: initial, count, offset })
    const entries = rows(data.files).filter(file => !file._hidden && (!file.rid || file.rid === room.id))
    // Rocket.Chat may prepend the selected file on every page, outside its pagination count.
    if (!offset && !entries.some(file => file._id === initial)) return { files: [] }
    const files = await this.decodeFiles(room.id, entries.filter(file => file._id !== initial))
    const next = typeof data.total === 'number' && data.total > offset + count && entries.length ? offset + count : undefined
    return { files: files.filter(file => file.kind === 'image' && file.id), next }
  }

  private async decodeFiles(rid: string, entries: Json[]) {
    const decoded = await Promise.all(entries.filter(row => !row.expiresAt).map(async row => {
      const file = await this.encryption.readFile(rid, row)
      if (!file) return
      const user = object(row.user)
      const id = string(row.userId) || string(user._id)
      if (id) file.uploader = { id, name: string(user.name) || string(user.username) }
      file.uploadedAt = time(row.uploadedAt) || undefined
      return file
    }))
    return decoded.filter(file => !!file)
  }

  async removeFile(roomId: string, fileId: string) {
    const data = await this.api.post('chat.delete', { roomId, fileId })
    const message = object(data.message)
    if (message.rid && message.rid !== roomId) throw new ClientError('invalid')
    return required(message._id || data._id)
  }

  find(query: string, scope: DirectoryScope = 'all', offset = 0, sort?: DirectorySort) {
    return this.directory.find(query, scope, offset, sort)
  }

  roomParent(room: Room) { return this.directory.parent(room) }

  previewRoom(rid: string) { return this.directory.preview(rid) }

  async direct(username: string | string[]) {
    const body = Array.isArray(username) ? { usernames: username.join(',') } : { username }
    const room = object((await this.api.post('dm.create', body)).room)
    return required(room._id || room.rid)
  }

  async acceptInvite(token: string) {
    return required(object((await this.api.post('useInviteToken', { token })).room).rid)
  }

  async join(rid: string, related = false, joinCode?: string) {
    if (this.directory.hidden.has(rid)) return this.hideRoom(rid, false)
    if (related) {
      try { await this.api.post('rooms.join', { roomId: rid, joinCode }); return }
      catch (error) {
        if (!(error instanceof ClientError) || error.reason !== 'unsupported') throw error
      }
    }
    await this.api.post('channels.join', { roomId: rid, joinCode })
  }

  async leave(room: Room, channels?: string[]) {
    if (room.type === 'l') throw new ClientError('unsupported')
    if (room.teamMain && room.teamId) {
      await this.api.post('teams.leave', { teamId: room.teamId, rooms: channels?.length ? [...new Set(channels)] : undefined })
      return
    }
    await this.api.post(room.type === 'd' ? 'dm.close' : apiGroup(room) + '.leave', { roomId: room.id })
  }

  async create(options: RoomCreation) {
    const { name, usernames: members } = options
    const policy = this.server.encryption
    if (options.kind === 'discussion') {
      const { parent } = options
      if (parent.type === 'l' || parent.parentId || this.server.discussions === false || parent.archived) throw new ClientError('denied')
      const encrypted = parent.encrypted || parent.type !== 'c' && !!policy?.forcePrivate || options.encrypted
      if (encrypted && (!policy?.enabled || parent.type === 'c')) throw new ClientError('denied')
      const data = await this.api.post('rooms.createDiscussion', {
        prid: parent.id, pmid: options.messageId, t_name: name, users: members, encrypted,
        topic: options.topic, reply: encrypted ? undefined : options.reply,
      })
      const result = object(data.discussion)
      return { id: required(result._id || result.rid), skipped: array(result.skippedMembers).length }
    }
    const { privateRoom } = options
    const teamId = options.kind === 'channel' ? options.teamId : undefined
    const encrypted = privateRoom && (!!policy?.forcePrivate || options.encrypted)
    if (encrypted && !policy?.enabled) throw new ClientError('denied')
    const readOnly = options.broadcast || options.readOnly || false
    const extraData = { broadcast: !!options.broadcast, encrypted, teamId, topic: options.topic }
    if (options.kind === 'team') {
      const data = await this.api.post('teams.create', { name, members, type: privateRoom ? 1 : 0, room: { extraData, readOnly } })
      return { id: required(object(data.team).roomId), skipped: array(data.skippedMembers).length }
    }
    const data = await this.api.post(privateRoom ? 'groups.create' : 'channels.create', {
      name, members, ...(readOnly && { readOnly }), ...(teamId || options.broadcast || options.topic || privateRoom && policy?.enabled ? { extraData } : {}),
    })
    const result = object(data.group ?? data.channel)
    return { id: required(result._id), skipped: array(data.skippedMembers ?? result.skippedMembers).length }
  }

  async related(room: Room, kind: RelatedKind, offset: number, query?: string) {
    const page = { count: pageSize, offset }
    const data = kind === 'teamRooms'
      ? await this.api.get('teams.listRooms', { teamId: required(room.teamId), filter: query || undefined, ...page })
      : await this.api.get('rooms.getDiscussions', { roomId: room.id, ...page })
    const entries = rows(kind === 'teamRooms' ? data.rooms : data.discussions)
    const rooms = entries.filter(row => row._id !== room.id && !row.archived &&
      (kind === 'teamRooms' ? row.teamId === room.teamId : row.prid === room.id)).map(row => ({
      id: required(row._id), title: string(row.fname) || required(row.name),
      privateRoom: row.t === 'p', autoJoin: row.teamDefault === true, encrypted: row.encrypted === true,
    }))
    return { rooms, count: entries.length, more: more(data, entries.length, offset) }
  }

  async invite(room: Room, userId: string | string[]) {
    if (room.type === 'd' || room.type === 'l') throw new ClientError('unsupported')
    const userIds = [...new Set([userId].flat().filter(id => id && id !== this.auth.userId))]
    if (!userIds.length || userIds.length > 50) throw new ClientError('invalid')
    if (room.teamMain && room.teamId) {
      await this.api.post('teams.addMembers', { teamId: room.teamId, members: userIds.map(userId => ({ userId })) })
      return
    }
    await this.api.post(apiGroup(room) + '.invite', { roomId: room.id, ...userIds.length === 1 ? { userId: userIds[0] } : { userIds } })
  }

  async settingRooms(query: string) {
    const data = await this.api.list('rooms.autocomplete.channelAndPrivate', { selector: JSON.stringify({ name: query.trim() }) })
    return rows(data).flatMap(row => {
      const id = string(row._id)
      const title = string(row.fname) || string(row.name)
      return id && title && (row.t === 'c' || row.t === 'p') && !row.archived && !row.prid && !row.federated ? [{ id, title }] : []
    })
  }

  async runCommand(rid: string, command: string, params: string, thread?: string) {
    await this.api.post('commands.run', { roomId: rid, command, params, tmid: thread })
  }

  async setStatus(status: Presence, text?: string, expiresAt?: string) {
    await this.api.post('users.setStatus', { status, message: text, expiresAt })
  }

  async savePreferences(data: Partial<ChatPreferences>) {
    const response = await this.api.post('users.setPreferences', { data })
    const user = object(response.user)
    if (user._id && user._id !== this.auth.userId) throw new ClientError('invalid')
    const values = object(object(user.settings).preferences)
    this.chatPreferences = decodePreferences({ ...data, ...values }, this.chatPreferences)
    return this.chatPreferences
  }

  async setPreference(value: ThreadPreference) {
    await this.api.post('users.setPreferences', { data: { alsoSendThreadToChannel: value } })
  }

  stream(emit: Parameters<Client['stream']>[0]) {
    this.connection = connectStream(this.server.url, this.auth, event => {
      if (event.kind === 'public-setting' && !publicKeys.includes(event.id)) return
      if (event.kind === 'status-presets') this.statusList = undefined
      if (event.kind === 'message' && event.message.encrypted) {
        void this.encryption.read(event.message).then(message => emit({ kind: 'message', message }))
      } else emit(event)
    })
    return this.connection
  }

  async logout() { await this.api.post('logout') }
}
