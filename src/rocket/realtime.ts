import { isTauri } from '@tauri-apps/api/core'
import type { Auth, Stream, StreamEvent } from '../domain/model'
import { array, decodeMessage, object, presence, string, strings, type Json } from './decode'
import { loopback, socketUrl } from './urls'

type Emit = (event: StreamEvent) => void
export interface Socket {
  send(text: string): Promise<void>
  close(): void
}
export type OpenSocket = (url: string, receive: (raw: string) => void, lost: () => void) => Promise<Socket>

const openSocket: OpenSocket = async (url, receive, lost) => {
  if (isTauri()) {
    const { default: WebSocket } = await import('@tauri-apps/plugin-websocket')
    const socket = await WebSocket.connect(url)
    const stop = socket.addListener(message => {
      if (message.type === 'Text') receive(message.data)
      if (message.type === 'Close') lost()
    })
    return {
      send: text => socket.send(text),
      close() { stop(); void socket.disconnect().catch(() => undefined) },
    }
  }
  if (!import.meta.env.DEV || !loopback(new URL(url))) throw new Error('native-only')
  return new Promise<Socket>((resolve, reject) => {
    const ws = new WebSocket(url)
    ws.onopen = () => resolve({ send: async text => ws.send(text), close: () => ws.close() })
    ws.onclose = lost
    ws.onerror = () => { reject(new Error('closed')); lost() }
    ws.onmessage = event => { if (typeof event.data === 'string') receive(event.data) }
  })
}

export function decodeEvent(frame: Json, userId: string, room: string | undefined, session?: string): StreamEvent | undefined {
  const fields = object(frame.fields)
  const key = string(fields.eventName)
  const args = array(fields.args)
  const [scope, type] = key.split('/')
  const item = object(args[0])
  if (frame.collection === 'stream-room-messages' && room && key === room && item.rid === room) {
    return { kind: 'message', message: decodeMessage(item, userId) }
  }
  if (frame.collection === 'stream-notify-room' && room && scope === room) {
    if (type === 'e2e.keyRequest' && string(args[0])) return { kind: 'key-request', rid: room, keyId: string(args[0]) }
    if (type === 'deleteMessage' && string(item._id)) return { kind: 'delete', rid: room, id: string(item._id) }
    if (type === 'deleteMessageBulk') return { kind: 'rooms', rid: room, bulk: true }
    if (type === 'typing' || type === 'user-activity') {
      return {
        kind: 'typing', rid: room, username: string(args[0]),
        active: args[1] === true || strings(args[1]).includes('user-typing'),
        thread: string(object(args[2]).tmid) || undefined,
      }
    }
  }
  if (frame.collection === 'stream-notify-user' && scope === userId) {
    if (type === 'force_logout' && Array.isArray(fields.args)) {
      if (args[0] == null || args[0] === '' || session && args[0] === session) return { kind: 'session-revoked' }
      return
    }
    if (type === 'subscriptions-changed' || type === 'rooms-changed') {
      const row = object(args[1])
      const rid = string(type === 'subscriptions-changed' ? row.rid : row._id)
      return { kind: 'rooms', rid: rid || undefined, removed: args[0] === 'removed' }
    }
    if (type === 'notification') {
      const payload = object(item.payload)
      const sender = object(payload.sender)
      if (!payload.rid || !payload._id || sender._id === userId) return
      return {
        kind: 'notification', rid: string(payload.rid), id: string(payload._id),
        thread: string(payload.tmid) || undefined,
        sender: string(sender.name) || string(sender.username) || string(item.title), text: string(item.text),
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

export function connectStream(server: string, auth: Auth, username: string, emit: Emit, open = openSocket): Stream {
  let stopped = false
  let connected = false
  let session: string | undefined
  let room: string | undefined
  let connection: Socket | undefined
  let attempt = 0
  let sequence = 0
  let generation = 0
  let lastFrame = 0
  let roomSubs: string[] = []
  let observed = new Set<string>()
  let retry: ReturnType<typeof setTimeout> | undefined
  let monitor: ReturnType<typeof setInterval> | undefined

  function close() {
    generation++
    connected = false
    session = undefined
    clearTimeout(retry)
    clearInterval(monitor)
    roomSubs = []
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
  }

  function presenceDelta(added: string[], removed: string[]) {
    if (!connected || !added.length && !removed.length) return
    send({ msg: 'sub', id: String(++sequence), name: 'stream-user-presence', params: ['', { added, removed }] })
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
        if (frame.id !== 'auth' || connected) break
        if (frame.error || object(frame.result).id !== auth.userId) { disconnected(epoch, true); return }
        connected = true
        attempt = 0
        for (const event of ['subscriptions-changed', 'rooms-changed', 'notification', 'force_logout']) sub('notify-user', auth.userId + '/' + event)
        subscribeRoom()
        presenceDelta([...observed], [])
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
      case 'nosub':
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
    presence(ids) {
      const next = new Set(ids)
      presenceDelta([...next].filter(id => !observed.has(id)), [...observed].filter(id => !next.has(id)))
      observed = next
    },
    watch(rid) {
      if (room === rid) return
      room = rid
      if (connected) subscribeRoom()
    },
    typing(rid, active, thread) {
      if (connected && room === rid) send({
        msg: 'method', id: String(++sequence), method: 'stream-notify-room',
        params: [rid + '/user-activity', username, active ? ['user-typing'] : [], thread ? { tmid: thread } : {}],
      })
    },
    stop() { stopped = true; close() },
  }
}
