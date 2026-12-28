import type { Attachment, Client, Collection, Identity, Message, Outgoing, Presence, RelatedKind, Room, RoomCreation, Server, ThreadFilter, ThreadPreference, User } from '../domain/model'
import { inTimeline, newId, offlineSearch, preview } from '../domain/history'
import { decodeRooms, mediaKind } from '../rocket/decode'
import { ClientError } from '../rocket/errors'
import cover from './cover.svg?raw'

export const demoUrl = 'https://demo.rocket.invalid'
const people: User[] = [
  { id: 'myself', username: 'sasha', name: 'Саша Ветров', status: 'online' },
  { id: 'lera', username: 'lera', name: 'Валерия Соколова', status: 'online' },
  { id: 'ivan', username: 'ivan', name: 'Иван Орлов', status: 'away' },
  { id: 'tonya', username: 'tonya', name: 'Анна Котова', status: 'online' },
  { id: 'timur', username: 'timur', name: 'Тимур Беляев', status: 'busy' },
  { id: 'yulia', username: 'yulia', name: 'Юлия Белова', status: 'offline' },
]
export const demoUser = people[0]!
export const demoServer: Server = {
  url: demoUrl, name: 'Орбита', version: 'Демо', loginForm: false, ldap: false, threadDefault: 'default',
  maxMessage: 5000, maxFile: 104857600, threads: true,
}

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const art: Attachment = {
  name: 'Северное озеро.svg', url: '/file-upload/lake/cover.svg', type: 'image/svg+xml',
  kind: 'image', size: new Blob([cover]).size, id: 'lake',
}

export class DemoClient implements Client {
  private people = copy(people)
  private roster: Room[] = []
  private timeline: Message[] = []
  private filesById = new Map<string, Blob>([['lake', new Blob([cover], { type: art.type })]])
  private removed = new Map<string, { rid: string; at: number }>()
  private preference: ThreadPreference = 'default'

  constructor() {
    this.addRoom('design', 'дизайн', 'c', 'Макеты, иллюстрации и обратная связь', { favorite: true })
    this.addRoom('team', 'общий', 'c', 'Новости студии и общие вопросы', { favorite: true, unread: 2, alert: true })
    this.addRoom('product', 'продукт', 'c', 'Всё о приложении')
    this.addRoom('brand', 'айдентика', 'p', 'Рабочая группа')
    this.addRoom('offtopic', 'кофейня', 'c', 'Книги, поездки и разговоры за кофе', { unread: 3, alert: true })
    this.addRoom('releases', 'релизы', 'c', 'Новости релизов', { readOnly: true })
    for (const person of this.people.slice(1)) {
      this.addRoom(person.id, person.name, 'd', '', { name: person.username, peer: person.username, members: 2 })
    }

    const now = Math.floor(Date.now() / 60000) * 60000
    const add = (rid: string, author: number, text: string, minutes: number, fields: Partial<Message> = {}) => {
      const ms = now - minutes * 60000
      const msg: Message = {
        id: 'demo' + this.timeline.length, rid, author: this.people[author]!, text,
        time: ms, updated: ms, pinned: false, starred: false, replies: 0, edited: false,
        encrypted: false, attachments: [], reactions: [], ...fields,
      }
      this.insert(msg)
      return msg
    }
    add('design', 2, 'Выложил сетку и компоненты в общий файл. Можете забирать в работу.', 1520, { pinned: true })
    add('design', 3, 'Доброе утро! Как у нас дела с обложкой для путеводителя?', 58)
    add('design', 1, 'Привет! Закончила иллюстрацию. Как вам такой вариант?', 45, {
      attachments: [art], starred: true,
      reactions: [{ code: ':heart:', usernames: ['ivan', 'tonya', 'timur'] }, { code: ':fire:', usernames: ['sasha', 'yulia'] }],
      replies: 3, replyTime: now - 36 * 60000, participants: ['ivan', 'tonya', 'sasha'], following: true,
    })
    add('design', 2, 'Нравится тёплый свет на берегу!', 43, { thread: 'demo2' })
    add('design', 3, 'А если немного увеличить лодку?', 39, { thread: 'demo2' })
    add('design', 0, 'Проверю, как она выглядит на маленьком экране.', 36, { thread: 'demo2' })
    add('design', 4, 'Здорово! А квадратная версия для мобильного уже есть?', 24)
    add('design', 0, 'Собрал оба формата в макете, сейчас проверяю отступы.', 16, {
      reactions: [{ code: ':+1:', usernames: ['lera', 'timur'] }],
    })
    add('design', 1, 'Спасибо, Саша! Тогда покажем команде на встрече в 15:00.', 2)
    add('team', 5, 'Всем привет! В пятницу встречаемся в студии.', 72)
    add('team', 3, 'Кто сможет прийти к одиннадцати?', 30)
    add('product', 2, 'Собрали список пожеланий для следующей версии.', 80)
    add('brand', 3, 'Положила шрифты в общую папку.', 169)
    add('offtopic', 5, 'Поделитесь любимыми маршрутами за городом?', 245)
    add('offtopic', 4, 'Я за прогулку вдоль озера!', 243)
    add('offtopic', 1, 'У меня есть карта троп, скину вечером.', 240)
    add('releases', 4, 'Вышло обновление для всех платформ.', 1300)
    add('lera', 1, 'Скинула тебе ссылку на макет', 9)
    add('ivan', 2, 'Созвонимся после обеда?', 49)
    add('tonya', 0, 'Спасибо за комментарии!', 94)
    add('timur', 4, 'Встречу перенёс на пятницу', 205)
    add('yulia', 5, 'Хороших выходных!', 1590)
  }

  private addRoom(id: string, title: string, type: Room['type'], topic: string, extra: Partial<Room> = {}) {
    const row = decodeRooms([{ _id: id, t: type, name: title, topic, usersCount: people.length }], [{ rid: id }], demoUser)[0]!
    this.roster.push({ ...row, lastTime: Date.now(), ...extra })
  }

  private room(id: string) {
    const item = this.roster.find(room => room.id === id)
    if (!item) throw new ClientError('missing')
    return item
  }

  private lookup(id: string) {
    const message = this.timeline.find(m => m.id === id)
    if (!message) throw new ClientError('missing')
    return message
  }

  private insert(msg: Message) {
    this.timeline.push(msg)
    const room = this.room(msg.rid)
    if (inTimeline(msg)) Object.assign(room, { lastTime: msg.time, lastText: preview(msg) })
  }

  async me(): Promise<Pick<Identity, 'user' | 'preference'>> { return { user: copy(this.people[0]!), preference: this.preference } }
  async rooms() { return copy(this.roster).sort((a, b) => b.lastTime - a.lastTime) }

  async history(room: Room, before?: number) {
    const list = this.timeline.filter(m => m.rid === room.id && (!before || m.time < before) && inTimeline(m))
    return { messages: copy(list.slice(-50)), more: list.length > 50 }
  }

  async changes(rid: string, since: number) {
    return {
      updated: copy(this.timeline.filter(m => m.rid === rid && m.updated >= since)),
      deleted: [...this.removed].filter(([, m]) => m.rid === rid && m.at >= since).map(([id]) => id),
    }
  }

  async get(id: string) { return copy(this.lookup(id)) }

  async send(post: Outgoing) {
    const time = Date.now()
    const file = post.file
    const msg: Message = {
      id: post.id, rid: post.rid, time, updated: time, text: post.text, author: this.people[0]!,
      thread: post.thread, mirror: post.mirror, pinned: false, starred: false, edited: false, encrypted: false, replies: 0,
      reactions: [], attachments: file ? [{ ...file, kind: mediaKind(file.type), id: file.uploadedId, url: '/file-upload/' + file.uploadedId }] : [],
    }
    if (msg.thread) {
      const root = this.lookup(msg.thread)
      root.replies++
      root.replyTime = time
      root.updated = time
      root.following = true
    }
    this.insert(msg)
    return copy(msg)
  }

  async upload(_: Outgoing, data: Blob, progress: (percent: number) => void, signal: AbortSignal) {
    signal.throwIfAborted()
    const id = newId()
    this.filesById.set(id, data)
    progress(100)
    return id
  }

  async asset(path: string) {
    const value = this.filesById.get(path.split('/')[2] ?? '')
    if (!value) throw new ClientError('missing')
    return value
  }

  async edit(_: string, id: string, text: string) {
    const msg = this.lookup(id)
    Object.assign(msg, { text, updated: Date.now(), edited: true })
    return copy(msg)
  }

  async remove(rid: string, id: string) {
    this.timeline = this.timeline.filter(m => m.id !== id)
    this.removed.set(id, { rid, at: Date.now() })
  }

  async react(id: string, code: string, add: boolean) {
    const item = this.lookup(id)
    const users = new Set(item.reactions.find(r => r.code === code)?.usernames)
    if (add) users.add(demoUser.username)
    else users.delete(demoUser.username)
    item.reactions = item.reactions.filter(r => r.code !== code)
    if (users.size) item.reactions.push({ code, usernames: [...users] })
    item.updated = Date.now()
  }

  async flag(id: string, kind: 'star' | 'pin' | 'follow', set: boolean) {
    const msg = this.lookup(id)
    msg[kind === 'pin' ? 'pinned' : kind === 'star' ? 'starred' : 'following'] = set
    msg.updated = Date.now()
  }

  async read(id: string, value: boolean) { Object.assign(this.room(id), { unread: value ? 0 : 1, alert: !value }) }
  async readThread(id: string) {
    const room = this.room(this.lookup(id).rid)
    room.threadUnread = room.threadUnread.filter(root => root !== id)
  }
  async favorite(id: string, value: boolean) { this.room(id).favorite = value }
  async mute(id: string, value: boolean) { this.room(id).muted = value }
  async thread(id: string) { return { messages: copy(this.timeline.filter(m => m.thread === id)), more: false } }

  async list(rid: string, kind: Exclude<Collection, 'members' | 'files'>, filter: ThreadFilter, query: string) {
    const all = this.timeline.filter(m => m.rid === rid)
    const items = kind === 'search' ? offlineSearch(all, query) : all.filter(m => {
      if (kind === 'starred') return m.starred
      if (kind === 'pinned') return m.pinned
      return !!m.replies && (filter === 'all' || (filter === 'unread' ? this.room(rid).threadUnread.includes(m.id) : m.following))
    })
    return { messages: copy(items), more: false }
  }

  async members(room: Room) {
    const members = copy(this.people.filter(p => room.type !== 'd' || p.id === demoUser.id || p.id === room.id))
    return { members, more: false }
  }
  async files(room: Room) {
    const files = copy(this.timeline.filter(m => m.rid === room.id).flatMap(m => m.attachments))
    return { files, count: files.length, more: false }
  }
  async find(query: string) {
    const matches = (name: string) => name.toLowerCase().includes(query.toLowerCase().replace(/^[@#]/, ''))
    const users = this.people.filter(p => p.id !== demoUser.id && (matches(p.name) || matches(p.username)))
    const rooms = this.roster.filter(r => r.type !== 'd' && matches(r.name))
    return copy({ users, rooms })
  }
  async direct(username: string) {
    const user = this.people.find(p => p.username === username)
    if (!user) throw new ClientError('missing')
    if (!this.roster.some(r => r.id === user.id)) this.addRoom(user.id, user.name, 'd', '', { name: username, peer: username, members: 2 })
    return user.id
  }
  async join(rid: string) { this.room(rid) }
  async leave(room: Room) { this.roster = this.roster.filter(r => r.id !== room.id) }
  async create(options: RoomCreation) {
    const { name } = options
    if (this.roster.some(room => room.name === name)) throw new ClientError('conflict')
    const id = newId()
    const privateRoom = options.kind === 'discussion' ? options.parent.type !== 'c' : options.privateRoom
    this.addRoom(id, name, privateRoom ? 'p' : 'c', '', {
      members: 1 + options.usernames.length, teamMain: options.kind === 'team',
      teamId: options.kind === 'team' ? id : options.kind === 'channel' ? options.teamId : undefined,
      parentId: options.kind === 'discussion' ? options.parent.id : undefined,
    })
    return { id, skipped: 0 }
  }
  async related(room: Room, kind: RelatedKind, offset: number) {
    const rooms = this.roster.filter(row => row.id !== room.id && (kind === 'discussions'
      ? row.parentId === room.id : row.teamId && row.teamId === room.teamId)).slice(offset)
      .map(row => ({ id: row.id, title: row.title, encrypted: false, privateRoom: row.type === 'p' }))
    return { rooms, more: false, count: rooms.length }
  }
  async invite(room: Room) { this.room(room.id).members++ }
  async setStatus(status: Presence, text: string) { Object.assign(this.people[0]!, { status, statusText: text }) }
  async setPreference(value: ThreadPreference) { this.preference = value }
  stream() { return { watch() {}, typing() {}, stop() {} } }
  async logout() { this.filesById.clear() }
}
