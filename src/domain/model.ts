import type { CalendarApi } from './calendar'
import type { AnnouncementApi } from './announcements'
import type { CardApi, MessageCard } from './cards'
import type { Point } from './location'
import type { MessageTools } from './message-tools'
import type { MessageRules, Permission } from './permissions'
import type { AccessStep, AccountRules, SecurityApi } from './security'
import type { ChatPreferences } from './chat-preferences'
import type { MemberApi, MemberFilter } from './members'
import type { RoomApi, RoomNotifications } from './room-tools'
import type { ProfileApi } from './profile'

export type RoomKind = 'c' | 'p' | 'd' | 'l'
export type ThreadPreference = 'always' | 'never' | 'default'
export type Presence = 'online' | 'busy' | 'away' | 'offline'
export type MediaKind = 'thumbnail' | 'image' | 'audio' | 'video' | 'document'
export type ThreadFilter = 'unread' | 'following' | 'all'
export type Collection = 'pinned' | 'starred' | 'mentions' | 'threads' | 'files' | 'members' | 'search'
export type Connection = 'connecting' | 'live' | 'polling' | 'offline' | 'expired'
export type Status = 'waiting' | 'sending' | 'failed' | 'uncertain'

export interface Server {
  url: string
  name: string
  version: string
  build?: string
  setup?: 'pending' | 'in_progress'
  loginForm: boolean
  entry?: {
    registration?: 'public' | 'secret'
    requireName: boolean
    confirmPassword: boolean
    approval: boolean
    verify: boolean
    reset: boolean
    guest: boolean
  }
  accountRules?: AccountRules
  chatDefaults?: ChatPreferences
  notificationRules?: { email: boolean }
  previewAllowed?: boolean
  displayRoles?: boolean
  realNames?: boolean
  livechat?: boolean
  livechatPolicy?: {
    comment: boolean
    alwaysEmail: boolean
  }
  businessHours?: boolean
  departmentRemoval?: boolean
  managePresence?: boolean
  embed?: boolean
  shareLocation?: boolean
  katex?: { parenthesis: boolean; dollar: boolean }
  messageRules?: MessageRules
  retention?: boolean
  hiddenEvents?: string[]
  colorPreview?: boolean
  groupingSeconds?: number
  slackBridge?: boolean
  translate?: boolean
  /** Community restricts message writes and discussions independently of room and administration permissions. */
  readOnly?: boolean
  threadDefault: ThreadPreference
  directLimit?: number
  selfDM?: boolean
  convertLongText?: boolean
  maxMessage: number
  maxFile: number
  threads: boolean
  discussions?: boolean
  encryption?: {
    enabled: boolean
    disabledByServer?: boolean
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
  utcOffset?: number
  roles?: string[]
}

export interface Identity {
  required?: AccessStep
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
  announcement?: string
  teamId?: string
  teamMain?: boolean
  parentId?: string
  peer?: string
  peerId?: string
  visitorId?: string
  directMembers?: string[]
  favorite: boolean
  encrypted: boolean
  encryptionDisabled?: boolean
  federated?: boolean
  federation?: {
    protocol: 'Matrix' | 'XMPP'
    origin?: string
    blocked?: 'legacy' | 'disabled' | 'unavailable'
  }
  keyState?: 'locked' | 'waiting' | 'ready'
  readOnly: boolean
  restricted?: boolean
  silenced?: boolean
  exempt?: boolean
  reactWhenReadOnly?: boolean
  ignored?: string[]
  hiddenEvents?: string[]
  avatarTag?: string
  silencedUsers?: string[]
  allowedUsers?: string[]
  broadcast?: boolean
  blocked?: boolean
  blocker?: boolean
  abac?: boolean
  abacLocked?: boolean
  archived: boolean
  muted: boolean
  notifications?: RoomNotifications
  translate?: boolean
  translationLanguage?: string
  roles?: string[]
  unread: number
  alert: boolean
  mentions: number
  lastRead: number
  lastTime: number
  lastText: string | { key: string }
  lastAuthor?: string
  lastAuthorId?: string
  lastIsText?: boolean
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

export type FileFilter = 'all' | 'image' | 'audio' | 'video' | 'text' | 'application'

export interface AssetLoad {
  signal: AbortSignal
  progress?: (received: number) => void
}

export interface Attachment {
  id?: string
  uploader?: { id: string; name: string }
  uploadedAt?: number
  name: string
  url: string
  type: string
  size: number
  kind: MediaKind
  thumb?: string
  dimensions?: { width: number; height: number }
  description?: string
  labels?: string[]
  translations?: Record<string, string>
  encryption?: EncryptedFile
}

export interface Reaction {
  code: string
  usernames: string[]
}

export interface MessageQuote {
  translations?: Record<string, string>
  href: string
  author: string
  text: string
  time: number
}

export interface Message {
  cards?: MessageCard[]
  location?: Point
  id: string
  rid: string
  text: string
  author: User
  time: number
  updated: number
  mentioned?: boolean
  mentionNames?: string[]
  hasLink?: boolean
  alias?: string
  private?: boolean
  editedAt?: number
  editor?: string
  editDescription?: string
  groupable?: boolean
  translations?: Record<string, string>
  edited: boolean
  pinned: boolean
  starred: boolean
  encrypted: boolean
  unlocked?: boolean
  ciphertext?: unknown
  removedFiles?: 'all' | string[]
  eventType?: string
  eventTarget?: string
  system?: string
  discussionId?: string
  reactions: Reaction[]
  attachments: Attachment[]
  quotes?: MessageQuote[]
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

export type DirectorySort = { field: 'name' | 'username' | 'email' | 'createdAt' | 'usersCount' | 'lastMessage'; order: 1 | -1 }
export type DirectoryScope = 'all' | 'channels' | 'teams' | 'users' | 'external' | 'hidden' | 'archived'
export interface RoomParent {
  id: string
  title: string
  name: string
  access: 'open' | 'hidden' | 'public'
}
export interface RoomResult {
  type?: RoomKind
  id: string
  name: string
  title: string
  topic?: string
  archived?: boolean
  hidden?: boolean
  team?: boolean
  locked?: boolean
  members?: number
  direct?: boolean
}

export interface Directory {
  rooms: RoomResult[]
  users: User[]
  next?: number
}

export interface RoomPreview {
  topic: string
  description: string
  announcement: string
  code: boolean
  messages: Message[]
}

export type RelatedKind = 'teamRooms' | 'discussions'
export interface RelatedRoom {
  id: string
  title: string
  privateRoom: boolean
  autoJoin?: boolean
  encrypted: boolean
}

export type RoomCreation = {
  name: string
  topic?: string
  readOnly?: boolean
  broadcast?: boolean
  usernames: string[]
  encrypted: boolean
} & (
  | { kind: 'channel'; privateRoom: boolean; teamId?: string }
  | { kind: 'team'; privateRoom: boolean }
  | { kind: 'discussion'; parent: Room; messageId?: string; reply?: string }
)

export interface Draft {
  text: string
  mirror?: boolean
  replyTo?: string
  quoteIds?: string[]
  quoteRooms?: { id: string; rid: string }[]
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
  file?: { name: string; type: string; size: number; description?: string; uploadedId?: string; url?: string; encryption?: EncryptedFile; withoutE2EE?: true }
  status: Status
  reason?: string
  progress?: number
  attempts: number
  verify?: boolean
  submittedAt?: number
}

export type SubscriptionChange = Partial<Pick<Room, 'unread' | 'mentions' | 'alert' | 'lastRead' | 'favorite' | 'threadUnread' | 'threadMentions'>>

export type Activity = 'typing' | 'recording' | 'uploading' | 'playing'
export interface ParticipantActivity {
  name: string
  activity: Activity
}

export type StreamEvent =
  | { kind: 'announcements' }
  | { kind: 'message'; message: Message }
  | { kind: 'delete'; rid: string; id: string }
  | { kind: 'room-activity'; rid: string; thread?: string; name: string; activity?: Activity }
  | { kind: 'roles'; rid: string }
  | { kind: 'account-changed' }
  | { kind: 'membership'; role: string; grant: boolean }
  | { kind: 'badge'; user: string; role: string; grant: boolean }
  | { kind: 'role-labels' }
  | { kind: 'roles-ready' }
  | { kind: 'permission'; permission: Permission }
  | { kind: 'avatar'; username: string; tag: string }
  | { kind: 'room-avatar'; rid: string; tag: string }
  | { kind: 'profile-name'; id: string; username: string; name: string }
  | { kind: 'custom-emoji' | 'custom-sounds' | 'status-presets' }
  | { kind: 'public-setting'; id: string }
  | { kind: 'rooms'; rid?: string; latest?: Pick<Message, 'id' | 'time'>; newRoom?: boolean; subscription?: SubscriptionChange; removed?: boolean; bulk?: { ids: string[]; filesOnly: boolean } }
  | { kind: 'key-request'; rid: string; keyId: string }
  | { kind: 'session-revoked' }
  | { kind: 'calendar'; id: string; start: number }
  | { kind: 'notification'; rid: string; id: string; thread?: string; sender: string; senderId?: string; text: string }
  | { kind: 'presence'; id: string; status: Presence; text?: string }
  | { kind: 'inquiries' }
  | { kind: 'state'; state: 'connected' | 'lost' | 'denied' }

export interface Stream {
  watch(rid?: string): void
  inquiries?(keys: string[]): void
  activity?(away: boolean): void
  presence?(ids: string[]): void
  roomActivity(rid: string, name: string, actions: Exclude<Activity, 'playing'>[], thread?: string): void
  stop(): void
}

export interface Encryption {
  canResetRoomKey?(rid: string): boolean
  resetRoomKey?(rid: string): Promise<void>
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

export interface CustomEmoji { id?: string; name: string; aliases: string[]; path: string }

export interface Client {
  presets?(): Promise<import('./admin/statuses').Preset[]>
  readonly phone?: import('./phone').PhoneApi
  support?(): Promise<import('./support/service').SupportApi>
  administration?(): Promise<import('./admin/console').Administration>
  acceptInvite?(token: string): Promise<string>
  customEmojis?(): Promise<CustomEmoji[]>
  settingRooms?(query: string): Promise<{ id: string; title: string }[]>
  runCommand?(rid: string, command: string, params: string, thread?: string): Promise<void>
  readonly people?: MemberApi
  readonly roomTools?: RoomApi
  readonly messageTools?: MessageTools
  readonly calendar?: CalendarApi
  readonly announcements?: AnnouncementApi
  readonly cards?: CardApi
  readonly ownProfile?: ProfileApi
  readonly security?: SecurityApi
  encryption?: Encryption
  me(): Promise<{ user: User; preference: ThreadPreference; required?: AccessStep }>
  presence?(ids: string[]): Promise<User[]>
  pushInfo?(): Promise<{ enabled: boolean; standard: boolean }>
  serverTime?(): number
  settings?(): Promise<Server>
  rooms(): Promise<Room[]>
  history(room: Pick<Room, 'id' | 'type'>, before?: number, offset?: number): Promise<Page>
  historyContext?(rid: string, query: HistoryQuery): Promise<HistoryPage | undefined>
  changes(rid: string, since: number): Promise<Changes>
  get(id: string): Promise<Message>
  quoteSources?(rid: string, ids: string[]): Promise<Message[]>
  send(item: Outgoing): Promise<Message>
  sendPoint?(rid: string, value: Point, thread?: string): Promise<Message>
  sendPlain?(rid: string, text: string, active: () => boolean, thread?: string, mirror?: boolean): Promise<Message>
  upload(item: Outgoing, data: Blob, progress: (percent: number) => void, signal: AbortSignal): Promise<string>
  asset(path: string, limit: number, load?: AssetLoad): Promise<Blob>
  saveAsset?(path: string, limit: number, name: string): Promise<boolean>
  edit(rid: string, id: string, text: string, encrypted?: boolean, shareMentions?: boolean): Promise<Message>
  remove(rid: string, id: string): Promise<void>
  react(id: string, code: string, add: boolean): Promise<void>
  flag(id: string, kind: 'star' | 'pin' | 'follow', set: boolean): Promise<void>
  read(rid: string, value: boolean, options?: { from?: string; threads?: boolean }): Promise<void>
  hideRoom?(rid: string, hidden: boolean): Promise<void>
  roomParent?(room: Room): Promise<RoomParent | undefined>
  readThread(id: string): Promise<void>
  favorite(rid: string, value: boolean): Promise<void>
  mute(rid: string, value: boolean): Promise<void>
  thread(id: string, offset: number): Promise<Page>
  threadContext?(rid: string, thread: string, aroundId: string): Promise<HistoryPage | undefined>
  list(rid: string, kind: Exclude<Collection, 'members' | 'files'>, filter: ThreadFilter, query: string, offset: number): Promise<Page>
  members(room: Room, offset: number, options?: MemberFilter): Promise<{ members: User[]; more: boolean }>
  removeFile?(rid: string, fileId: string): Promise<string>
  images?(room: Room, initial: string, offset: number): Promise<{ files: Attachment[]; next?: number }>
  files(room: Room, offset: number, query?: string, group?: FileFilter): Promise<{ files: Attachment[]; count: number; more: boolean }>
  find(query: string, scope?: DirectoryScope, offset?: number, sort?: DirectorySort): Promise<Directory>
  previewRoom?(rid: string): Promise<RoomPreview>
  direct(username: string | string[]): Promise<string>
  join(rid: string, related?: boolean, joinCode?: string): Promise<void>
  leave(room: Room, channels?: string[]): Promise<void>
  create(options: RoomCreation): Promise<{ id: string; skipped: number }>
  related(room: Room, kind: RelatedKind, offset: number, query?: string): Promise<{ rooms: RelatedRoom[]; count: number; more: boolean }>
  invite(room: Room, userId: string | string[]): Promise<void>
  setStatus(status: Presence, text?: string, expiresAt?: string): Promise<void>
  chatPreferences?: ChatPreferences
  accountSnapshot?(): Promise<{ roles?: string[]; preferences?: ChatPreferences; preference?: ThreadPreference }>
  savePreferences?(data: Partial<ChatPreferences>): Promise<ChatPreferences>
  setPreference(value: ThreadPreference): Promise<void>
  stream(emit: (event: StreamEvent) => void): Stream
  logout(): Promise<void>
}
