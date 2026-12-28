export type RoomKind = 'c' | 'p' | 'd'
export type ThreadPreference = 'always' | 'never' | 'default'
export type Presence = 'online' | 'busy' | 'away' | 'offline'
export type MediaKind = 'thumbnail' | 'image' | 'audio' | 'video' | 'document'
export type ThreadFilter = 'unread' | 'following' | 'all'
export type Collection = 'pinned' | 'starred' | 'threads' | 'files' | 'members' | 'search'
export type Connection = 'connecting' | 'live' | 'polling' | 'offline' | 'expired'
export type Status = 'waiting' | 'sending' | 'failed' | 'uncertain'

export interface Server {
  url: string
  name: string
  version: string
  build?: string
  loginForm: boolean
  ldap: boolean
  readOnly?: boolean
  threadDefault: ThreadPreference
  maxMessage: number
  maxFile: number
  threads: boolean
  discussions?: boolean
  encryption?: {
    enabled: boolean
    defaultPrivate: boolean
    forcePrivate: boolean
    files: boolean
    allowUnencrypted?: boolean
    mentions?: boolean
  }
}

export interface User {
  id: string
  username: string
  name: string
  status?: Presence
  statusText?: string
}

export interface Identity {
  key: string
  server: Server
  user: User
  preference: ThreadPreference
}

export interface Auth {
  userId: string
  token: string
}

export interface Room {
  id: string
  type: RoomKind
  name: string
  title: string
  topic: string
  teamId?: string
  teamMain?: boolean
  parentId?: string
  peer?: string
  peerId?: string
  favorite: boolean
  encrypted: boolean
  federated?: boolean
  keyState?: 'locked' | 'waiting' | 'ready'
  readOnly: boolean
  archived: boolean
  muted: boolean
  unread: number
  alert: boolean
  mentions: number
  lastRead: number
  lastTime: number
  lastText: string | { key: string }
  threadUnread: string[]
  threadMentions?: string[]
  threadsCheckedAt?: number
  threadReads?: { id: string; time: number }[]
  threadCounts?: ThreadCount[]
  members: number
}

export interface ThreadCount {
  id: string
  since?: number
  value: number
  partial: boolean
  checked?: number
  revision?: number
}

export interface EncryptedFile {
  key: JsonWebKey
  iv: string
  hash: string
}

export interface Attachment {
  id?: string
  name: string
  url: string
  type: string
  size: number
  kind: MediaKind
  thumb?: string
  description?: string
  encryption?: EncryptedFile
}

export interface Reaction {
  code: string
  usernames: string[]
}

export interface Message {
  id: string
  rid: string
  text: string
  author: User
  time: number
  updated: number
  edited: boolean
  pinned: boolean
  starred: boolean
  encrypted: boolean
  unlocked?: boolean
  ciphertext?: unknown
  removedFiles?: 'all' | string[]
  system?: string
  discussionId?: string
  reactions: Reaction[]
  attachments: Attachment[]
  thread?: string
  mirror?: boolean
  replies: number
  replyTime?: number
  following?: boolean
  participants?: string[]
}

export interface Page {
  messages: Message[]
  more: boolean
  /** Number of rows consumed before client-side filtering. */
  count?: number
}

export type HistoryQuery = { lastSeen: number } | { aroundId: string } | { previous: string } | { next: string }

export interface HistoryRange {
  from: number
  to: number
  unreadSince?: number
  previous?: string
  next?: string
}

export interface HistoryPage {
  messages: Message[]
  previous?: string
  next?: string
}

export interface Changes {
  updated: Message[]
  deleted: string[]
}

export interface Directory {
  rooms: { id: string; name: string; title: string; topic?: string }[]
  users: User[]
}

export type RelatedKind = 'teamRooms' | 'discussions'
export interface RelatedRoom {
  id: string
  title: string
  privateRoom: boolean
  encrypted: boolean
}

export type RoomCreation = {
  name: string
  usernames: string[]
  encrypted: boolean
} & (
  | { kind: 'channel'; privateRoom: boolean; teamId?: string }
  | { kind: 'team'; privateRoom: boolean }
  | { kind: 'discussion'; parent: Room; messageId?: string }
)

export interface Draft {
  text: string
  mirror?: boolean
  replyTo?: string
}

export interface Outgoing {
  id: string
  rid: string
  created: number
  thread?: string
  mirror?: boolean
  text: string
  secure?: boolean
  shareMentions?: true
  file?: { name: string; type: string; size: number; uploadedId?: string; url?: string; encryption?: EncryptedFile; withoutE2EE?: true }
  status: Status
  reason?: string
  progress?: number
  attempts: number
  verify?: boolean
  submittedAt?: number
}

export type StreamEvent =
  | { kind: 'message'; message: Message }
  | { kind: 'delete'; rid: string; id: string }
  | { kind: 'typing'; rid: string; username: string; active: boolean; thread?: string }
  | { kind: 'rooms'; rid?: string; removed?: boolean; bulk?: boolean }
  | { kind: 'key-request'; rid: string; keyId: string }
  | { kind: 'session-revoked' }
  | { kind: 'notification'; rid: string; id: string; thread?: string; sender: string; text: string }
  | { kind: 'presence'; id: string; status: Presence; text?: string }
  | { kind: 'state'; state: 'connected' | 'lost' | 'denied' }

export interface Stream {
  watch(rid?: string): void
  presence?(ids: string[]): void
  typing(rid: string, active: boolean, thread?: string): void
  stop(): void
}

export interface Encryption {
  setEnabled(room: Room, value: boolean): Promise<void>
  state(): Promise<'locked' | 'ready' | 'setup'>
  unlock(password: string): Promise<void>
  create(password: string): Promise<void>
  change(oldPassword: string, password: string): Promise<void>
  reset(method: string, code: string): Promise<void>
  prepare(rid: string, initialize: boolean): Promise<boolean>
  share(rid: string): Promise<number>
  requestReceived(rid: string, keyId: string): void
  forget(rid: string): void
  lock(): void
}

export interface Client {
  encryption?: Encryption
  me(): Promise<{ user: User; preference: ThreadPreference }>
  presence?(ids: string[]): Promise<User[]>
  pushInfo?(): Promise<{ enabled: boolean; standard: boolean }>
  serverTime?(): number
  settings?(): Promise<Server>
  rooms(): Promise<Room[]>
  history(room: Room, before?: number, offset?: number): Promise<Page>
  historyContext?(rid: string, query: HistoryQuery): Promise<HistoryPage | undefined>
  changes(rid: string, since: number): Promise<Changes>
  get(id: string): Promise<Message>
  send(item: Outgoing): Promise<Message>
  upload(item: Outgoing, data: Blob, progress: (percent: number) => void, signal: AbortSignal): Promise<string>
  asset(path: string, limit: number): Promise<Blob>
  saveAsset?(path: string, limit: number, name: string): Promise<boolean>
  edit(rid: string, id: string, text: string, encrypted?: boolean, shareMentions?: boolean): Promise<Message>
  remove(rid: string, id: string): Promise<void>
  react(id: string, code: string, add: boolean): Promise<void>
  flag(id: string, kind: 'star' | 'pin' | 'follow', set: boolean): Promise<void>
  read(rid: string, value: boolean): Promise<void>
  readThread(id: string): Promise<void>
  favorite(rid: string, value: boolean): Promise<void>
  mute(rid: string, value: boolean): Promise<void>
  thread(id: string, offset: number): Promise<Page>
  threadContext?(rid: string, thread: string, aroundId: string): Promise<HistoryPage | undefined>
  list(rid: string, kind: Exclude<Collection, 'members' | 'files'>, filter: ThreadFilter, query: string, offset: number): Promise<Page>
  members(room: Room, offset: number): Promise<{ members: User[]; more: boolean }>
  files(room: Room, offset: number): Promise<{ files: Attachment[]; count: number; more: boolean }>
  find(query: string): Promise<Directory>
  direct(username: string): Promise<string>
  join(rid: string, related?: boolean): Promise<void>
  leave(room: Room): Promise<void>
  create(options: RoomCreation): Promise<{ id: string; skipped: number }>
  related(room: Room, kind: RelatedKind, offset: number): Promise<{ rooms: RelatedRoom[]; count: number; more: boolean }>
  invite(room: Room, userId: string): Promise<void>
  setStatus(status: Presence, text: string): Promise<void>
  setPreference(value: ThreadPreference): Promise<void>
  stream(emit: (event: StreamEvent) => void): Stream
  logout(): Promise<void>
}
