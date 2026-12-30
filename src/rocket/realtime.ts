import { openSocket, type Socket } from '../platform/socket'
export type { OpenSocket, Socket } from '../platform/socket'
import type { SettingsMethod } from './admin/settings'
import type { Auth, Stream, StreamEvent, SubscriptionChange } from '../domain/model'
import { array, decodeMessage, object, presence, string, strings, time, type Json } from './decode'
import { decodePermission } from './permission'
import { ClientError } from '../domain/errors'
import { PresenceStream } from './presence'
import { socketUrl } from '../domain/urls'

type Emit = (event: StreamEvent) => void


function subscriptionChange(row: Json): SubscriptionChange {
  const change: SubscriptionChange = {}
  if (typeof row.unread === 'number' && Number.isSafeInteger(row.unread) && row.unread >= 0) change.unread = row.unread
  if (typeof row.alert === 'boolean') change.alert = row.alert
  if (typeof row.f === 'boolean') change.favorite = row.f
  if (typeof row.userMentions === 'number' && typeof row.groupMentions === 'number') {
    change.mentions = Math.max(0, row.userMentions + row.groupMentions)
  }
  if (row.ls && time(row.ls)) change.lastRead = time(row.ls)
  if (Array.isArray(row.tunread)) change.threadUnread = [...new Set(strings(row.tunread))]
  if (Array.isArray(row.tunreadUser) || Array.isArray(row.tunreadGroup)) {
    change.threadMentions = [...new Set([...strings(row.tunreadUser), ...strings(row.tunreadGroup)])]
  }
  return change
}

export function decodeEvent(frame: Json, userId: string, room: string | undefined, session?: string): StreamEvent | undefined {
  const fields = object(frame.fields)
  const key = string(fields.eventName)
  const args = array(fields.args)
  const [scope, type] = key.split('/')
  const item = object(args[0])
  if (frame.collection === 'stream-livechat-inquiry-queue-observer' && (key === 'public' || key === 'agent/' + userId || scope === 'department') &&
    ['added', 'changed', 'removed'].includes(string(item.type))) return { kind: 'inquiries' }
  if (frame.collection === 'stream-notify-all') {
    if (key === 'deleteCustomSound' || key === 'updateCustomSound') return { kind: 'custom-sounds' }
    if (key === 'public-settings-changed') {
      const id = string(object(args[1])._id)
      if (id) return { kind: 'public-setting', id }
    }
  }
  if (frame.collection === 'stream-notify-logged') {
    if (key === 'banner-changed') return { kind: 'announcements' }
    if (key === 'updateAvatar') {
      const tag = string(item.etag)
      if (tag.length > 256) return
      if (string(item.rid)) return { kind: 'room-avatar', rid: string(item.rid), tag }
      if (string(item.username)) return { kind: 'avatar', username: string(item.username), tag }
    }
    if (key === 'Users:NameChanged' && string(item._id) && string(item.username)) {
      return { kind: 'profile-name', id: string(item._id), username: string(item.username), name: string(item.name) || string(item.username) }
    }
    if (key === 'updateEmojiCustom' || key === 'deleteEmojiCustom') return { kind: 'custom-emoji' }
    if (key === 'updateCustomUserStatus' || key === 'deleteCustomUserStatus') return { kind: 'status-presets' }
    if (key === 'permissions-changed' && ['inserted', 'changed', 'updated', 'removed'].includes(string(args[0]))) {
      return { kind: 'permission', permission: decodePermission(object(args[1]), args[0] === 'removed') }
    }
    if (key === 'roles-change') {
      if (string(item.scope)) return { kind: 'roles', rid: string(item.scope) }
      const user = string(object(item.u)._id)
      if ((!Object.hasOwn(item, 'scope') || item.scope === null || item.scope === '') && user &&
        string(item._id) && (item.type === 'added' || item.type === 'removed')) {
        const role = string(item._id)
        const grant = item.type === 'added'
        return user === userId ? { kind: 'membership', role, grant } : { kind: 'badge', user, role, grant }
      }
      if (!user && string(item._id) && ['added', 'removed', 'changed'].includes(string(item.type))) return { kind: 'role-labels' }
    }
  }
  if (frame.collection === 'stream-room-messages' && room && key === room && item.rid === room) {
    return { kind: 'message', message: decodeMessage(item, userId) }
  }
  if (frame.collection === 'stream-notify-room' && room && scope === room) {
    if (key === room + '/messagesRead') {
      const until = time(item.until)
      const thread = string(item.tmid)
      if (!until || (item.rid != null && item.rid !== room) ||
          (item.tmid != null && (!thread || thread.length > 256 || /[\s/]/.test(thread)))) return
      return { kind: 'messages-read', rid: room, until, thread: thread || undefined }
    }
    if (type === 'e2e.keyRequest' && string(args[0])) return { kind: 'key-request', rid: room, keyId: string(args[0]) }
    if (type === 'deleteMessage' && string(item._id)) return { kind: 'delete', rid: room, id: string(item._id) }
    if (type === 'deleteMessageBulk' && (!item.rid || item.rid === room)) {
      const ids = [...new Set(strings(item.ids).filter(id => id && id.length <= 256))]
      return { kind: 'rooms', rid: room, bulk: { ids, filesOnly: item.filesOnly === true } }
    }
    if ((type === 'typing' || type === 'user-activity') && key === room + '/' + type) {
      const name = string(args[0]).trim()
      const thread = object(args[2]).tmid
      if (!name || name.length > 256 || /[\r\n]/.test(name) ||
        thread != null && (typeof thread !== 'string' || thread.length > 256)) return
      if (type === 'typing' ? typeof args[1] !== 'boolean' : !Array.isArray(args[1])) return
      const actions = args[1] === true ? ['user-typing'] : strings(args[1])
      const activity = (['recording', 'uploading', 'typing', 'playing'] as const).find(kind => actions.includes('user-' + kind))
      return { kind: 'room-activity', rid: room, name, activity, thread: thread || undefined }
    }
  }
  if (frame.collection === 'stream-notify-user' && scope === userId) {
    if (key === userId + '/banners') return { kind: 'announcements' }
    if (type === 'userData' && item.id === userId && key === userId + '/userData') {
      // Use events only as invalidations. Only the authenticated REST response can change access or preferences.
      if (item.type === 'removed' || item.type === 'inserted') return { kind: 'account-changed' }
      if (item.type !== 'updated') return
      const keys = [...Object.keys(object(item.diff)), ...Object.keys(object(item.unset))]
      if (keys.some(key => /^(?:roles|banners|settings(?:\.preferences)?)(?:\.|$)/.test(key))) return { kind: 'account-changed' }
      return
    }
    if (type === 'force_logout' && Array.isArray(fields.args)) {
      if (args[0] == null || args[0] === '' || session && args[0] === session) return { kind: 'session-revoked' }
      return
    }
    if (type === 'subscriptions-changed' || type === 'rooms-changed') {
      const row = object(args[1])
      const rid = string(type === 'subscriptions-changed' ? row.rid : row._id)
      if (type === 'rooms-changed' && rid && args[0] === 'updated') {
        const last = object(row.lastMessage)
        const stamp = time(row.lm) || time(last.ts)
        const id = string(last._id)
        if (stamp > 0 && (!last.rid || last.rid === rid)) {
          return { kind: 'rooms', rid, latest: { id: id.length <= 256 ? id : '', time: stamp } }
        }
      }
      if (type === 'subscriptions-changed' && rid && args[0] === 'inserted' && !row.ls && row.alert === true && row.open !== false) {
        return { kind: 'rooms', rid, newRoom: true }
      }
      if (type === 'subscriptions-changed' && rid && args[0] === 'updated' && row.open !== false) {
        return { kind: 'rooms', rid, subscription: subscriptionChange(row) }
      }
      return { kind: 'rooms', rid: rid || undefined, removed: args[0] === 'removed' }
    }
    if (type === 'message' && item.rid && item._id) {
      const user = object(item.u)
      const sender = { ...user, _id: string(user._id) || string(user.username) || 'rocket.cat' }
      return { kind: 'message', message: decodeMessage({ ...item, u: sender, private: true }, userId) }
    }
    if (type === 'calendar') {
      const payload = object(item.payload)
      const id = string(payload._id)
      const start = time(payload.startTimeUtc)
      if (id && id.length < 256 && start) return { kind: 'calendar', id, start }
    }
    if (type === 'notification') {
      const payload = object(item.payload)
      const sender = object(payload.sender)
      if (!payload.rid || !payload._id || sender._id === userId) return
      return {
        kind: 'notification', rid: string(payload.rid), id: string(payload._id),
        thread: string(payload.tmid) || undefined,
        senderId: string(sender._id), sender: string(sender.name) || string(sender.username) || string(item.title), text: string(item.text),
      }
    }
  }
  if (frame.collection === 'stream-user-presence') {
    const tuple = array(args[0])
    const code = presence(tuple[1])
    if (code && key) return { kind: 'presence', id: key, status: code, text: string(tuple[2]) }
    const status = presence(item.status)
    if (status && item._id) return { kind: 'presence', id: string(item._id), status, text: string(item.statusText) }
  }
}

export interface RocketStream extends Stream {
  presenceReady(): Promise<void> | undefined
  settingsRequest(method: SettingsMethod): Promise<unknown>
}

export function connectStream(server: string, auth: Auth, emit: Emit, open = openSocket): RocketStream {
  let stopped = false
  let connected = false
  let session: string | undefined
  let room: string | undefined
  let receipts = false
  let connection: Socket | undefined
  let attempt = 0
  let sequence = 0
  let generation = 0
  let lastFrame = 0
  let roomSubs: string[] = []
  let rolesSub: string | undefined
  const queues = new Map<string, string>()
  const contacts = new PresenceStream(change => {
    const id = String(++sequence)
    send({ msg: 'sub', id, name: 'stream-user-presence', params: ['', change] })
    return id
  })
  let retry: ReturnType<typeof setTimeout> | undefined
  let monitor: ReturnType<typeof setInterval> | undefined

  let pending: { id: string; resolve: (value: unknown) => void; reject: (error: ClientError) => void } | undefined
  function settingsRequest(method: SettingsMethod): Promise<unknown> {
    if (!connected || !connection) return Promise.reject(new ClientError('offline'))
    if (pending) return Promise.reject(new ClientError('conflict'))
    const id = String(++sequence)
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        if (pending?.id === id) pending.reject(new ClientError('offline'))
      }, 30000)
      const clear = () => { clearTimeout(timeout); pending = undefined }
      pending = {
        id,
        resolve(value) { clear(); resolve(value) },
        reject(error) { clear(); reject(error) },
      }
      send({ msg: 'method', method, params: [], id })
    })
  }

  function close() {
    contacts.disconnect()
    rolesSub = undefined
    pending?.reject(new ClientError('offline'))
    generation++
    connected = false
    session = undefined
    clearTimeout(retry)
    clearInterval(monitor)
    roomSubs = []
    queues.clear()
    const active = connection
    connection = undefined
    active?.close()
  }

  function disconnected(epoch: number, denied = false) {
    if (stopped || generation !== epoch) return
    close()
    emit({ kind: 'state', state: denied ? 'denied' : 'lost' })
    if (!stopped) {
      const delay = Math.min(60000, 1200 * 2 ** Math.min(attempt++, 6))
      retry = setTimeout(start, delay + Math.random() * 500)
    }
  }

  function send(frame: Json) {
    const epoch = generation
    void connection?.send(JSON.stringify(frame)).catch(() => disconnected(epoch))
  }

  function sub(name: string, key: string) {
    const id = String(++sequence)
    send({ msg: 'sub', id, name: 'stream-' + name, params: [key, { useCollection: false, args: [] }] })
    return id
  }

  function subscribeRoom() {
    for (const id of roomSubs) send({ msg: 'unsub', id })
    roomSubs = []
    if (!room) return
    roomSubs.push(sub('room-messages', room), sub('notify-room', room + '/deleteMessage'),
      sub('notify-room', room + '/deleteMessageBulk'), sub('notify-room', room + '/user-activity'),
      sub('notify-room', room + '/e2e.keyRequest'))
    if (receipts) roomSubs.push(sub('notify-room', room + '/messagesRead'))
  }

  function receive(epoch: number, raw: string) {
    if (stopped || generation !== epoch) return
    let frame: Json
    try { frame = object(JSON.parse(raw)) } catch { return }
    lastFrame = Date.now()
    switch (frame.msg) {
      case 'ping': send({ msg: 'pong', id: frame.id }); break
      case 'failed': disconnected(epoch); break
      case 'connected':
        session = string(frame.session) || undefined
        send({ msg: 'method', method: 'login', id: 'auth', params: [{ resume: auth.token }] })
        break
      case 'result':
        if (connected && pending && frame.id === pending.id) {
          if (frame.error) {
            const code = object(frame.error).error
            if (code === 'error-email-send-failed' || code === 'error-invalid-email') pending.reject(new ClientError('server', 'admin.smtpFailed'))
            else if (code === 'too-many-requests') pending.reject(new ClientError('rate'))
            else pending.reject(new ClientError('denied'))
          }
          else pending.resolve(frame.result)
          break
        }
        if (frame.id !== 'auth' || connected) break
        if (frame.error || object(frame.result).id !== auth.userId) { disconnected(epoch, true); return }
        connected = true
        attempt = 0
        rolesSub = sub('notify-logged', 'roles-change')
        for (const key of ['banner-changed', 'permissions-changed', 'updateAvatar', 'Users:NameChanged',
          'deleteEmojiCustom', 'updateEmojiCustom', 'updateCustomUserStatus', 'deleteCustomUserStatus']) sub('notify-logged', key)
        for (const key of ['public-settings-changed', 'deleteCustomSound', 'updateCustomSound']) sub('notify-all', key)
        for (const event of ['subscriptions-changed', 'rooms-changed', 'notification', 'message', 'calendar', 'force_logout', 'userData', 'banners']) sub('notify-user', auth.userId + '/' + event)
        subscribeRoom()
        contacts.connect()
        emit({ kind: 'state', state: 'connected' })
        break
      case 'added':
      case 'changed': {
        if (!connected) break
        let event: StreamEvent | undefined
        try { event = decodeEvent(frame, auth.userId, room, session) } catch { return }
        if (event) emit(event)
        break
      }
      case 'ready':
        if (connected && rolesSub && array(frame.subs).includes(rolesSub)) {
          rolesSub = undefined
          emit({ kind: 'roles-ready' })
        }
        contacts.receive(frame)
        break
      case 'nosub':
        contacts.receive(frame)
        if (frame.error && roomSubs[0] === frame.id) emit({ kind: 'rooms', rid: room })
    }
  }

  function start() {
    if (stopped) return
    const epoch = ++generation
    lastFrame = Date.now()
    monitor = setInterval(() => {
      if (Date.now() - lastFrame > (connected ? 65000 : 16000)) disconnected(epoch)
      else if (connected) send({ msg: 'ping', id: String(++sequence) })
    }, 15000)
    void open(socketUrl(server), raw => receive(epoch, raw), () => disconnected(epoch)).then(active => {
      if (epoch !== generation || stopped) { active.close(); return }
      connection = active
      send({ msg: 'connect', version: '1', support: ['1', 'pre2', 'pre1'] })
    }).catch(() => disconnected(epoch))
  }

  start()
  return {
    settingsRequest,
    presence(ids) { contacts.update(ids) },
    presenceReady() { return contacts.ready() },
    inquiries(keys) {
      if (!connected) return
      const next = new Set(keys)
      for (const [key, id] of queues) if (!next.has(key)) {
        send({ msg: 'unsub', id })
        queues.delete(key)
      }
      for (const key of next) if (!queues.has(key)) queues.set(key, sub('livechat-inquiry-queue-observer', key))
    },
    watch(rid, readReceipts = false) {
      if (room === rid && receipts === readReceipts) return
      room = rid
      receipts = readReceipts
      if (connected) subscribeRoom()
    },
    activity(away) {
      if (connected) send({ msg: 'method', id: String(++sequence), method: away ? 'UserPresence:away' : 'UserPresence:online', params: [] })
    },
    roomActivity(rid, name, actions, thread) {
      if (connected && room === rid) send({
        msg: 'method', id: String(++sequence), method: 'stream-notify-room',
        params: [rid + '/user-activity', name, actions.map(action => 'user-' + action), thread ? { tmid: thread } : {}],
      })
    },
    stop() { stopped = true; close() },
  }
}
