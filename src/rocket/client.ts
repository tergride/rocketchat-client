import { features } from './features'
import type { Auth, Client, Collection, Directory, HistoryPage, HistoryQuery, Message, Outgoing, Page, Presence, RelatedKind, Room, RoomCreation, Server, ThreadFilter, ThreadPreference, User } from '../domain/model'
import { array, decodeMe, decodeMessage, decodeMessages, decodeRooms, decodeServer, decodeUser, object, preference, required, rows, string, type Json } from './decode'
import { attachmentMode } from '../domain/history'
import { sharedMentions } from '../domain/mentions'
import { ClientError } from '../domain/errors'
import { encryptFile, fileInfo, fileMessage } from './encryption/files'
import { Keychain } from './encryption/session'
import { connectStream } from './realtime'
import { Transport } from './transport'

export const pageSize = 50
const publicKeys = [
  'Site_Name', 'Accounts_ShowFormLogin', 'LDAP_Enable', 'Threads_enabled', 'Discussion_enabled', 'Message_MaxAllowedSize',
  'FileUpload_MaxFileSize', 'Accounts_Default_User_Preferences_alsoSendThreadToChannel',
  'Cloud_Workspace_AirGapped_Restrictions_Remaining_Days',
  'E2E_Enable', 'E2E_Enabled_Default_PrivateRooms', 'E2E_Force_Encryption_For_Private_Rooms', 'E2E_Enable_Encrypt_Files',
  'E2E_Allow_Unencrypted_Messages', 'E2E_Enabled_Mentions',
]
const apiGroup = (room: Room) => ({ c: 'channels', p: 'groups', d: 'dm' })[room.type]
const iso = (value: number) => new Date(value).toISOString()
const segment = encodeURIComponent
const more = (data: Json, length: number, offset = 0) =>
  typeof data.total === 'number' ? length > 0 && data.total > offset + length : length >= pageSize

export async function inspectServer(url: string) {
  const api = new Transport(url)
  const info = await api.get('info')
  required(info.version)
  const settings = await api.get('settings.public', { _id: publicKeys.join(',') })
  return decodeServer(api.server, info, rows(settings.settings))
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
  const client = new RocketClient(server, auth)
  const me = data.me ? await client.profile(object(data.me)) : await client.me()
  if (me.user.id !== auth.userId) throw new ClientError('invalid')
  client.user = me.user
  return { client, auth, ...me }
}

export class RocketClient implements Client {
  private readonly api: Transport
  readonly encryption: Keychain
  user?: User
  constructor(private readonly server: Server, private readonly auth: Auth, user?: User) {
    this.api = new Transport(server.url, auth)
    this.encryption = new Keychain(this.api, auth.userId)
    this.user = user
  }

  async me() { return this.profile(await this.api.get('me')) }

  serverTime() { return this.api.serverTime() }

  settings() { return inspectServer(this.server.url) }

  async pushInfo() {
    const data = await this.api.get('push.info')
    return { enabled: data.pushGatewayEnabled === true, standard: data.defaultPushGateway === true }
  }

  async presence(ids: string[]) {
    if (!ids.length) return []
    return rows((await this.api.get('users.presence', { ids: ids.join(',') })).users).map(decodeUser)
  }

  async profile(data: Json) {
    const me = decodeMe(data, this.server)
    if (me.user.id !== this.auth.userId) throw new ClientError('expired')
    this.user = me.user
    try {
      const prefs = await this.api.get('users.getPreferences')
      me.preference = preference(object(prefs.preferences).alsoSendThreadToChannel, me.preference)
    } catch (error) {
      if (error instanceof ClientError && error.reason === 'expired') throw error
    }
    return me
  }

  async rooms() {
    const user = this.user ?? (await this.me()).user
    const [rooms, subs] = await Promise.all([this.api.get('rooms.get'), this.api.get('subscriptions.get')])
    const source = rows(rooms.update ?? rooms.rooms)
    const subscriptions = rows(subs.update ?? subs.subscriptions)
    const decoded = decodeRooms(source, subscriptions, user)
    await this.encryption.reconcile(decoded, source, subscriptions)
    return decoded
  }

  private messages(data: unknown, rid?: string) {
    return Promise.all(decodeMessages(data, this.auth.userId, rid).map(message => this.encryption.read(message)))
  }

  async history(room: Room, before?: number, offset?: number): Promise<Page> {
    const data = await this.api.get(apiGroup(room) + '.history', {
      roomId: room.id, count: pageSize, latest: before ? iso(before) : undefined,
      inclusive: !!before, offset, showThreadMessages: false,
    })
    const messages = await this.messages(data.messages, room.id)
    return { messages, more: more(data, messages.length, offset) }
  }

  async historyContext(rid: string, query: HistoryQuery): Promise<HistoryPage | undefined> {
    if (!features(this.server).historyContext) return
    const params = { roomId: rid, count: pageSize, showThreadMessages: false }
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

  private message(data: Json, rid?: string, id?: string): Promise<Message> {
    const message = decodeMessage(data.message, this.auth.userId)
    if (rid && message.rid !== rid || id && message.id !== id) throw new ClientError('invalid')
    return this.encryption.read(message)
  }

  async get(id: string) {
    return this.message(await this.api.get('chat.getMessage', { msgId: id }), undefined, id)
  }

  private encryptAttachment(item: Outgoing) {
    if (!item.file) throw new ClientError('invalid')
    if (!this.encryption.secure(item.rid, !!item.secure)) return false
    const mode = attachmentMode(true, this.server.encryption)
    if (item.file.withoutE2EE && mode === 'plain' && !item.text && !item.file.encryption) return false
    if (!item.file.withoutE2EE && mode === 'encrypted') return true
    throw new ClientError('denied', 'errors.fileModeChanged')
  }

  private mentionFields(text: string, share?: boolean, editing = false) {
    const targets = share ? sharedMentions(text, this.server.encryption) : undefined
    if (!targets && !editing) return {}
    return { e2eMentions: { e2eUserMentions: targets?.users ?? [], e2eChannelMentions: targets?.channels ?? [] } }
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
      }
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
      content = JSON.stringify(await this.encryption.seal(item.rid, fileInfo(name, item.file.type, sealed.metadata)))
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
  asset(path: string, limit: number) { return this.api.asset(path, limit) }

  async edit(rid: string, id: string, text: string, encrypted?: boolean, shareMentions?: boolean) {
    const fields = this.encryption.secure(rid, encrypted)
      ? { content: await this.encryption.seal(rid, { msg: text }), ...this.mentionFields(text, shareMentions, true) }
      : { text }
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

  async read(rid: string, value: boolean) {
    await this.api.post(value ? 'subscriptions.read' : 'subscriptions.unread', { roomId: rid })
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
      rid, type: filter === 'all' ? undefined : filter, count: pageSize, offset,
    }) : kind === 'search' ? await this.api.get('chat.search', { ...common, searchText: query })
      : await this.api.get(kind === 'pinned' ? 'chat.getPinnedMessages' : 'chat.getStarredMessages', common)
    const raw = rows(data.threads ?? data.messages)
    const messages = await this.messages(raw, rid)
    return {
      messages: kind === 'search' ? messages.filter(m => !m.encrypted) : messages,
      count: raw.length, more: more(data, raw.length, offset),
    }
  }

  async members(room: Room, offset: number) {
    const data = await this.api.get(apiGroup(room) + '.members', { roomId: room.id, offset, count: pageSize })
    const members = rows(data.members).map(decodeUser)
    return { members, more: more(data, members.length, offset) }
  }

  async files(room: Room, offset: number) {
    const data = await this.api.get(apiGroup(room) + '.files', {
      roomId: room.id, offset, count: pageSize, onlyConfirmed: features(this.server).confirmedFiles || undefined,
    })
    const entries = rows(data.files)
    // Older servers can include uploads still awaiting rooms.mediaConfirm.
    const decoded = await Promise.all(entries.filter(row => !row.expiresAt).map(row => this.encryption.readFile(room.id, row)))
    return { files: decoded.filter(file => !!file), count: entries.length, more: more(data, entries.length, offset) }
  }

  async find(query: string): Promise<Directory> {
    const term = query.trim().replace(/^[@#]/, '')
    let users: unknown, rooms: unknown
    try {
      const result = await this.api.get('spotlight', { query: term, type: JSON.stringify({ users: true, rooms: true }) })
      users = result.users
      rooms = result.rooms
    } catch (error) {
      if (!(error instanceof ClientError && error.reason === 'unsupported')) throw error
      const search = (type: string) => this.api.get('directory', { text: term, type, workspace: 'local', count: 25 })
      const results = await Promise.all([search('users'), search('channels')])
      users = results[0].result
      rooms = results[1].result
    }
    return {
      users: array(users).filter(user => object(user)._id).map(decodeUser),
      rooms: array(rooms).map(object).filter(row => row._id && row.name && row.t !== 'd').map(row => ({
        id: required(row._id), name: required(row.name), title: string(row.fname) || required(row.name), topic: string(row.topic),
      })),
    }
  }

  async direct(username: string) {
    const room = object((await this.api.post('dm.create', { username })).room)
    return required(room._id || room.rid)
  }

  async join(rid: string, related = false) {
    if (related) {
      try { await this.api.post('rooms.join', { roomId: rid }); return }
      catch (error) {
        if (!(error instanceof ClientError) || error.reason !== 'unsupported') throw error
      }
    }
    await this.api.post('channels.join', { roomId: rid })
  }

  async leave(room: Room) {
    if (room.teamMain && room.teamId) {
      await this.api.post('teams.leave', { teamId: room.teamId })
      return
    }
    await this.api.post(room.type === 'd' ? 'dm.close' : apiGroup(room) + '.leave', { roomId: room.id })
  }

  async create(options: RoomCreation) {
    const { name, usernames: members } = options
    const policy = this.server.encryption
    if (options.kind === 'discussion') {
      const { parent } = options
      if (parent.parentId || this.server.discussions === false || parent.archived) throw new ClientError('denied')
      const encrypted = parent.encrypted || parent.type !== 'c' && !!policy?.forcePrivate || options.encrypted
      if (encrypted && (!policy?.enabled || parent.type === 'c')) throw new ClientError('denied')
      const data = await this.api.post('rooms.createDiscussion', {
        prid: parent.id, pmid: options.messageId, t_name: name, users: members, encrypted,
      })
      const result = object(data.discussion)
      return { id: required(result._id || result.rid), skipped: array(result.skippedMembers).length }
    }
    const { privateRoom } = options
    const teamId = options.kind === 'channel' ? options.teamId : undefined
    const encrypted = privateRoom && (!!policy?.forcePrivate || options.encrypted)
    if (encrypted && !policy?.enabled) throw new ClientError('denied')
    const extraData = { broadcast: false, encrypted, teamId }
    if (options.kind === 'team') {
      const data = await this.api.post('teams.create', { name, members, type: privateRoom ? 1 : 0, room: { extraData } })
      return { id: required(object(data.team).roomId), skipped: array(data.skippedMembers).length }
    }
    const data = await this.api.post(privateRoom ? 'groups.create' : 'channels.create', {
      name, members, ...(teamId || privateRoom && policy?.enabled ? { extraData } : {}),
    })
    const result = object(data.group ?? data.channel)
    return { id: required(result._id), skipped: array(data.skippedMembers ?? result.skippedMembers).length }
  }

  async related(room: Room, kind: RelatedKind, offset: number) {
    const page = { count: pageSize, offset }
    const data = kind === 'teamRooms'
      ? await this.api.get('teams.listRooms', { teamId: required(room.teamId), ...page })
      : await this.api.get('rooms.getDiscussions', { roomId: room.id, ...page })
    const entries = rows(kind === 'teamRooms' ? data.rooms : data.discussions)
    const rooms = entries.filter(row => row._id !== room.id && !row.archived &&
      (kind === 'teamRooms' ? row.teamId === room.teamId : row.prid === room.id)).map(row => ({
      id: required(row._id), title: string(row.fname) || required(row.name),
      privateRoom: row.t === 'p', encrypted: row.encrypted === true,
    }))
    return { rooms, count: entries.length, more: more(data, entries.length, offset) }
  }

  async invite(room: Room, userId: string) {
    if (room.type === 'd') throw new ClientError('unsupported')
    if (room.teamMain && room.teamId) {
      await this.api.post('teams.addMembers', { teamId: room.teamId, members: [{ userId }] })
      return
    }
    await this.api.post(apiGroup(room) + '.invite', { roomId: room.id, userId })
  }

  async setStatus(status: Presence, text: string) { await this.api.post('users.setStatus', { status, message: text }) }

  async setPreference(value: ThreadPreference) {
    await this.api.post('users.setPreferences', { data: { alsoSendThreadToChannel: value } })
  }

  stream(emit: Parameters<Client['stream']>[0]) {
    return connectStream(this.server.url, this.auth, this.user?.username ?? '', event => {
      if (event.kind === 'message' && event.message.encrypted) {
        void this.encryption.read(event.message).then(message => emit({ kind: 'message', message }))
      } else emit(event)
    })
  }

  async logout() { await this.api.post('logout') }
}
