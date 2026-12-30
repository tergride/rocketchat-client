import { hasRoomRestrictions } from './classification'
import { federationInfo } from './federation'
import { point } from '../domain/location'
import type { AccountRules } from '../domain/security'
import { t } from '../i18n'
import type { Attachment, CustomEmoji, MediaKind, Message, Presence, Room, Server, ThreadPreference, User } from '../domain/model'
import type { RoomNotifications, RoomAlert } from '../domain/room-tools'
import { roomPreview } from '../domain/history'
import { preferenceNames } from '../domain/chat-preferences'
import { decodePreferences } from './preferences'
import { eventKey } from '../domain/events'
import { ClientError } from '../domain/errors'

import { messageCards } from './cards'
import { isUpload, uploadId } from './uploads'
import { languageCode, offsetHours, translations } from './json'
import { object, string, number, array, strings, required, rows, time, type Json } from './json'
export { object, string, number, array, strings, required, rows, time, type Json } from './json'

export function preference(value: unknown, fallback: ThreadPreference = 'default'): ThreadPreference {
  return value === 'always' || value === 'never' || value === 'default' ? value : fallback
}

function accountRules(flags: Map<unknown, unknown>): AccountRules {
  const enabled = (name: string) => flags.get('Accounts_' + name) === true
  const factor = (name: string) => enabled('TwoFactorAuthentication_' + name + '_Enabled')
  const policy = (name: string) => flags.get('Accounts_Password_Policy_' + name)
  return {
    allowDelete: enabled('AllowDeleteOwnAccount'), allowExport: flags.get('UserData_EnableDownload') === true,
    email: enabled('TwoFactorAuthentication_Enabled') && factor('By_Email'),
    totp: enabled('TwoFactorAuthentication_Enabled') && factor('By_TOTP'),
    password: policy('Enabled') === true ? {
      min: number(policy('MinLength')), max: number(policy('MaxLength')),
      lower: policy('AtLeastOneLowercase') === true, upper: policy('AtLeastOneUppercase') === true,
      digit: policy('AtLeastOneNumber') === true, special: policy('AtLeastOneSpecialCharacter') === true,
      repeat: policy('ForbidRepeatingCharacters') ? number(policy('ForbidRepeatingCharactersCount')) : 0,
    } : undefined,
  }
}

export function decodeServer(url: string, info: Json, settings: Json[]): Server {
  const options = new Map(settings.map(setting => [setting._id, setting.value]))
  const mime = (key: string) => string(options.get(key)).toLowerCase().split(/[,\s]+/).filter(Boolean)
  const setup = options.get('Show_Setup_Wizard')
  const version = required(info.version)
  const build = (string(info.fossBuild) || string(object(info.fossBuild).version)).trim() || undefined
  return {
    url,
    name: string(options.get('Site_Name')) || new URL(url).hostname,
    version,
    build,
    setup: setup === 'pending' || setup === 'in_progress' ? setup : undefined,
    accountRules: accountRules(options),
    notificationRules: {
      email: options.get('Accounts_AllowEmailNotifications') === true,
    },
    livechat: options.get('Livechat_enabled') === true,
    livechatPolicy: {
      comment: options.get('Livechat_request_comment_when_closing_conversation') !== false,
      alwaysEmail: options.get('Livechat_transcript_send_always') === true,
    },
    businessHours: options.get('Livechat_enable_business_hours') === true,
    departmentRemoval: options.get('Omnichannel_enable_department_removal') === true,
    managePresence: options.get('Accounts_StatusVisibility_Admin_Enabled') === true && options.get('Accounts_UserStatus_Enabled') !== false,
    embed: options.get('API_Embed') === true,
    previewAllowed: options.get('Accounts_AllowFeaturePreview') === true,
    displayRoles: options.get('UI_DisplayRoles') !== false,
    realNames: options.get('UI_Use_Real_Name') === true,
    chatDefaults: decodePreferences(Object.fromEntries(preferenceNames.map(key => [key, options.get('Accounts_Default_User_Preferences_' + key)]))),
    shareLocation: options.get('MapView_Enabled') === true,
    katex: {
      parenthesis: options.get('Katex_Enabled') !== false && options.get('Katex_Parenthesis_Syntax') !== false,
      dollar: options.get('Katex_Enabled') !== false && options.get('Katex_Dollar_Syntax') === true,
    },
    hiddenEvents: strings(options.get('Hide_System_Messages')), retention: options.get('RetentionPolicy_Enabled') === true,
    messageRules: {
      edit: options.get('Message_AllowEditing') !== false, remove: options.get('Message_AllowDeleting') !== false,
      star: options.get('Message_AllowStarring') !== false, pin: options.get('Message_AllowPinning') !== false,
      editMinutes: number(options.get('Message_AllowEditing_BlockEditInMinutes')),
      deleteMinutes: number(options.get('Message_AllowDeleting_BlockDeleteInMinutes')),
      upload: options.get('FileUpload_Enabled') !== false, direct: options.get('FileUpload_Enabled_Direct') !== false,
      audio: options.get('Message_AudioRecorderEnabled') !== false, video: options.get('Message_VideoRecorderEnabled') !== false,
      allow: mime('FileUpload_MediaTypeWhiteList'), deny: mime('FileUpload_MediaTypeBlackList'),
    },
    loginForm: options.get('Accounts_ShowFormLogin') !== false,
    entry: {
      registration: options.get('Accounts_RegistrationForm') === 'Public' ? 'public' :
        options.get('Accounts_RegistrationForm') === 'Secret URL' ? 'secret' : undefined,
      approval: options.get('Accounts_ManuallyApproveNewUsers') === true,
      verify: options.get('Accounts_EmailVerification') === true,
      requireName: options.get('Accounts_RequireNameForSignUp') !== false,
      confirmPassword: options.get('Accounts_RequirePasswordConfirmation') !== false,
      reset: options.get('Accounts_PasswordReset') === true,
      guest: options.get('Accounts_AllowAnonymousRead') === true,
    },
    // FOSS has no cloud restriction handler, but a migrated installation can retain the old counter.
    readOnly: false,
    threadDefault: preference(options.get('Accounts_Default_User_Preferences_alsoSendThreadToChannel')),
    selfDM: options.get('Message_AllowDirectMessagesToYourself') !== false,
    directLimit: number(options.get('DirectMesssage_maxUsers')) || 1,
    colorPreview: options.get('HexColorPreview_Enabled') !== false,
    groupingSeconds: typeof options.get('Message_GroupingPeriod') === 'number' ? Math.max(0, number(options.get('Message_GroupingPeriod'))) : 300,
    slackBridge: options.get('SlackBridge_Enabled') === true,
    translate: options.get('AutoTranslate_Enabled') === true,
    convertLongText: options.get('Message_AllowConvertLongMessagesToAttachment') === true,
    maxMessage: number(options.get('Message_MaxAllowedSize')),
    maxFile: number(options.get('FileUpload_MaxFileSize')),
    threads: options.get('Threads_enabled') !== false,
    discussions: options.get('Discussion_enabled') !== false,
    encryption: {
      enabled: options.get('E2E_Enable') === true,
      disabledByServer: options.get('E2E_Enable') === false,
      defaultPrivate: options.get('E2E_Enabled_Default_PrivateRooms') === true,
      forcePrivate: options.get('E2E_Force_Encryption_For_Private_Rooms') === true,
      files: options.get('E2E_Enable_Encrypt_Files') !== false,
      allowUnencrypted: options.get('E2E_Allow_Unencrypted_Messages') === true,
      mentions: options.get('E2E_Enabled_Mentions') === true,
    },
  }
}

export function presence(value: unknown): Presence | undefined {
  if (value === 'online' || value === 'busy' || value === 'away' || value === 'offline') return value
  if (typeof value === 'number') return (['offline', 'online', 'away', 'busy'] as const)[value]
}

export function decodeCustomEmojis(data: Json): CustomEmoji[] {
  const valid = (value: string) => /^[\p{L}\p{M}\p{N}_+.-]{1,96}$/u.test(value) && !/^\.+$/.test(value)
  const list = Array.isArray(data.emojis) ? data.emojis : object(data.emojis).update
  return rows(list).flatMap(entry => {
    const name = string(entry.name)
    const extension = string(entry.extension).toLowerCase()
    if (!valid(name) || !/^(?:png|jpe?g|gif|webp|svg)$/.test(extension)) return []
    const revision = encodeURIComponent(string(entry.etag) || String(time(entry._updatedAt)))
    const path = '/emoji-custom/' + encodeURIComponent(name) + '.' + extension + '?etag=' + revision
    return [{ id: string(entry._id) || undefined, name, path, aliases: strings(entry.aliases).filter(valid) }]
  })
}

export function decodeUser(value: unknown): User {
  const row = object(value)
  const id = required(row._id)
  const username = string(row.username) || id
  return {
    id, username, name: string(row.name) || username, status: presence(row.status),
    statusText: string(row.statusText) || undefined, roles: Array.isArray(row.roles) ? strings(row.roles) : undefined,
  }
}

export function decodeMe(data: Json, server: Server) {
  const prefs = object(object(data.settings).preferences)
  return { user: { ...decodeUser(data), utcOffset: offsetHours(data.utcOffset) }, preference: preference(prefs.alsoSendThreadToChannel, server.threadDefault) }
}

export function mediaKind(type: string): MediaKind {
  if (type.startsWith('image/')) return 'image'
  if (type.startsWith('audio/')) return 'audio'
  if (type.startsWith('video/')) return 'video'
  return 'document'
}

export function decodeFile(file: Json, extra: Json = {}): Attachment | undefined {
  if (file.typeGroup === 'thumb') return
  const id = string(file._id) || string(extra.fileId)
  const name = string(file.name) || string(extra.title)
  const url = string(extra.title_link) || string(extra.video_url) || string(extra.audio_url)
    || string(extra.image_url) || string(file.url) || string(file.path)
    || (id ? `/file-upload/${encodeURIComponent(id)}/${encodeURIComponent(name || id)}` : '')
  if (!url || !url.startsWith('/') && !id && !extra.title_link_download) return
  const type = string(file.type) || string(extra.video_type) || string(extra.audio_type)
    || string(extra.image_type) || 'application/octet-stream'
  const image = string(extra.image_url)
  const width = number(object(extra.image_dimensions ?? extra.video_dimensions).width)
  const height = number(object(extra.image_dimensions ?? extra.video_dimensions).height)
  return {
    id: id || undefined, name: name || t('common.attachment'), url, type,
    kind: mediaKind(type),
    size: number(file.size) || number(extra.video_size) || number(extra.audio_size) || number(extra.image_size),
    thumb: string(extra.image_preview) || string(extra.video_preview) || string(extra.thumb_url)
      || (image && image !== url ? image : undefined),
    dimensions: width > 0 && height > 0 && width <= 100000 && height <= 100000 ? { width, height } : undefined,
    translations: translations(extra.translations),
    labels: Array.isArray(extra.labels) ? strings(extra.labels).slice(0, 100).map(label => label.slice(0, 256)) : undefined,
    description: string(extra.description) || string(extra.image_alt) || string(file.description) || undefined,
    encryption: extra.encryption ? {
      key: object(object(extra.encryption).key), iv: string(object(extra.encryption).iv), hash: string(object(extra.hashes).sha256),
    } : undefined,
  }
}

export function attachments(data: Json) {
  const files = array(data.files).map(object)
  if (!files.length && data.file) files.push(object(data.file))
  const items = array(data.attachments).map(object).filter(isUpload)
  // Rocket.Chat may insert a generated thumbnail into files directly after each original.
  // Match by upload ID first. The same display name can belong to several real uploads.
  const byId = new Map(files.map(file => [string(file._id), file]))
  const originals = items.map(item => string(item.fileId) || uploadId(item.title_link || item.video_url || item.audio_url || item.image_url))
  const reserved = new Set(originals.filter(Boolean))
  const thumbnails = new Set(items.flatMap(item => [uploadId(item.image_url), uploadId(item.thumb_url)]).filter(id => id && !reserved.has(id)))
  const remaining = files.filter(file => file.typeGroup !== 'thumb' && !reserved.has(string(file._id)) && !thumbnails.has(string(file._id)))
  const result: Attachment[] = []
  const seen = new Set<string>()
  function append(file: Json, item?: Json) {
    const decoded = decodeFile(file, item)
    if (!decoded) return
    const key = decoded.id || decoded.url
    if (seen.has(key)) return
    seen.add(key)
    result.push(decoded)
  }
  items.forEach((item, index) => {
    const id = originals[index]
    const file = id ? byId.get(id) ?? { _id: id } : remaining.shift()
    append(file ?? {}, item)
  })
  for (const file of remaining) append(file)
  return result
}

function removedFiles(data: Json): Message['removedFiles'] {
  const removed = array(data.attachments).map(object).filter(entry => entry.type === 'removed-file')
  if (!removed.length) return
  if (removed.some(entry => !string(entry.fileId))) return 'all'
  return removed.map(entry => string(entry.fileId))
}

export function availableFiles(data: Json, removed: Message['removedFiles']) {
  if (removed === 'all') return []
  const list = attachments(data)
  return removed ? list.filter(file => file.id && !removed.includes(file.id)) : list
}

export function decodeQuotes(data: Json) {
  const links = array(data.attachments).map(object).filter(entry => string(entry.message_link)).slice(0, 10)
  if (!links.length) return
  return links.map(entry => ({
    translations: translations(entry.translations),
    href: string(entry.message_link), author: string(entry.author_name).slice(0, 256),
    time: time(entry.ts), text: (string(entry.text) || string(object(array(entry.attachments)[0]).title)).slice(0, 1200),
  }))
}

export function decodeMessage(value: unknown, userId: string): Message {
  const data = object(value)
  const id = required(data._id)
  const rid = required(data.rid)
  const timestamp = time(data.ts)
  if (!timestamp) throw new ClientError('invalid')
  const author = decodeUser(data.u)
  const location = object(data.location)
  const coordinates = array(location.coordinates)
  const type = string(data.t)
  const first = object(array(data.attachments)[0])
  const pin = type === 'message_pinned_e2e'
  const encrypted = type !== 'rm' && (pin || type === 'e2e' || data.e2e === 'pending' || data.e2e === 'done')
  const removed = type === 'rm' ? 'all' : removedFiles(data)
  const reactions = Object.entries(object(data.reactions)).map(([code, entry]) => ({
    code, usernames: strings(object(entry).usernames),
  })).filter(item => item.usernames.length)
  return {
    location: !encrypted && type !== 'rm' && location.type === 'Point' && coordinates.length === 2 ? point(coordinates[0], coordinates[1]) : undefined,
    id, rid, author, text: encrypted || type === 'rm' ? '' : string(data.msg), time: timestamp,
    updated: time(data._updatedAt) || time(data.editedAt) || timestamp,
    mentionNames: !encrypted && type !== 'rm' && Array.isArray(data.mentions)
      ? rows(data.mentions).slice(0, 512).map(item => string(item.username).slice(0, 255)).filter(Boolean) : undefined,
    hasLink: !encrypted && type !== 'rm' && Array.isArray(data.urls) ? data.urls.length > 0 : undefined,
    mentioned: type !== 'rm' && array(data.mentions).some(item => object(item)._id === userId),
    alias: string(data.alias).slice(0, 256) || undefined, private: data.private === true,
    editedAt: time(data.editedAt) || undefined, editor: string(object(data.editedBy).username) || undefined,
    groupable: data.groupable === false ? false : undefined,
    editDescription: !encrypted && !removed && typeof first.description === 'string' ? first.description : undefined,
    translations: !encrypted && type !== 'rm' ? translations(data.translations) : undefined,
    edited: !!data.editedAt, pinned: data.pinned === true, encrypted,
    ciphertext: pin ? first.content : encrypted ? data.content ?? data.msg : undefined,
    starred: data.starred === true || array(data.starred).some(item => object(item)._id === userId),
    eventType: !encrypted && type ? type : undefined,
    eventTarget: !encrypted && type && ['livechat-close', 'au', 'ru', 'ui', 'user-muted', 'user-unmuted', 'user-banned', 'user-unbanned', 'subscription-role-added', 'subscription-role-removed'].includes(type)
      ? (string(data.msg) || string(object(data.u2).username)).slice(0, 256) : undefined,
    system: pin ? eventKey('message_pinned', '') : encrypted ? undefined : eventKey(type, string(data.msg)),
    discussionId: type === 'discussion-created' ? string(data.drid) || undefined : undefined,
    removedFiles: removed, reactions: type === 'rm' ? [] : reactions,
    attachments: encrypted ? [] : availableFiles(data, removed),
    cards: encrypted || type === 'rm' ? undefined : messageCards(data),
    quotes: encrypted || type === 'rm' ? undefined : decodeQuotes(data),
    thread: string(data.tmid) || undefined, mirror: data.tshow === true, replies: number(data.tcount),
    replyTime: time(data.tlm) || undefined, following: strings(data.replies).includes(userId),
    participants: strings(data.replies),
  }
}

export function decodeMessages(data: unknown, userId: string, rid?: string) {
  return rows(data).filter(row => !rid || row.rid === rid).map(item => decodeMessage(item, userId))
}

export function decodeNotifications(sub: Json): RoomNotifications {
  const level = (value: unknown, origin: unknown): RoomAlert =>
    origin === 'subscription' && (value === 'all' || value === 'mentions' || value === 'nothing') ? value : 'default'
  return {
    enabled: sub.disableNotifications !== true,
    muteGroup: sub.muteGroupMentions === true,
    unread: sub.hideUnreadStatus !== true,
    unreadAlert: level(sub.unreadAlert, 'subscription'),
    mentions: sub.hideMentionStatus !== true,
    desktop: level(sub.desktopNotifications, sub.desktopPrefOrigin),
    mobile: level(sub.mobilePushNotifications, sub.mobilePrefOrigin),
    email: level(sub.emailNotifications, sub.emailPrefOrigin),
    sound: string(sub.audioNotificationValue) || 'default',
  }
}

export function decodeRooms(rooms: Json[], subs: Json[], user: User, policy?: Server['encryption'], livechat = false): Room[] {
  const byId = new Map(rooms.map(room => [room._id, room]))
  const result: Room[] = []
  for (const sub of subs) {
    const id = string(sub.rid)
    const room = byId.get(id)
    if (!room || !id || sub.open === false) continue
    const type = sub.t ?? room.t
    if (type !== 'c' && type !== 'p' && type !== 'd' && !(livechat && type === 'l' && room.t === 'l')) continue
    const visitor = type === 'l' ? object(room.v) : undefined
    const names = strings(room.usernames)
    const group = type === 'd' && Math.max(names.length, strings(room.uids).length, number(room.usersCount)) > 2
    const peer = names.find(name => name !== user.username)
    const peers = strings(room.uids).filter(id => id !== user.id)
    const name = string(sub.name) || string(room.name) || (visitor ? string(visitor.username) || id : peer || user.username)
    const title = group ? string(room.fname) || names.filter(name => name !== user.username).join(', ') || name
      : string(sub.fname) || string(room.fname) || name
    const last = object(room.lastMessage)
    // The subscription can retain an earlier flag. Only an explicit server setting turns E2EE off globally.
    const flagged = room.encrypted === true || room.encrypted == null && sub.encrypted === true
    const encryptionDisabled = flagged && policy?.disabledByServer === true && !policy.enabled
    const encrypted = flagged && !encryptionDisabled
    const hidden = encrypted || last.t === 'e2e' || last.e2e === 'pending' || last.e2e === 'done'
    const latest = !hidden && last._id && last.ts && object(last.u)._id && last.rid === id ? decodeMessage(last, user.id) : undefined
    const roles = strings(sub.roles)
    const exempt = strings(room.unmuted).includes(user.username)
    const connection = federationInfo(room)
    const closed = type === 'l' && (room.open === false || !!room.closedAt)
    const silenced = closed || strings(room.muted).includes(user.username) || !!sub.blocked || !!sub.blocker
    const writable = roles.some(role => role === 'owner' || role === 'moderator') || user.roles?.includes('admin') || exempt
    result.push({
      visitorId: visitor ? string(visitor._id) || undefined : undefined,
      id, type, name, title, peer: type === 'd' && !group ? peer || name : undefined,
      directMembers: group ? names : undefined,
      teamId: string(room.teamId) || string(sub.teamId) || undefined,
      teamMain: room.teamMain === true || sub.teamMain === true,
      parentId: string(room.prid) || string(sub.prid) || undefined,
      peerId: type === 'd' && !group && peers.length === 1 ? peers[0] : undefined,
      topic: string(room.topic) || string(room.description), announcement: string(room.announcement).trim() || undefined,
      encrypted, encryptionDisabled, federated: room.federated === true, federation: connection, favorite: sub.f === true,
      translate: sub.autoTranslate === true, translationLanguage: languageCode(string(sub.autoTranslateLanguage)) ? string(sub.autoTranslateLanguage) : undefined,
      roles, notifications: decodeNotifications(sub), muted: sub.disableNotifications === true,
      archived: room.archived === true || closed,
      restricted: room.ro === true, exempt, silenced, reactWhenReadOnly: room.reactWhenReadOnly === true,
      hiddenEvents: strings(room.sysMes), avatarTag: string(room.avatarETag) || undefined,
      ignored: strings(sub.ignored), silencedUsers: strings(room.muted), allowedUsers: strings(room.unmuted),
      broadcast: room.broadcast === true,
      blocker: !!sub.blocker, blocked: !!sub.blocked, abac: hasRoomRestrictions(room),
      readOnly: room.ro === true && !writable || silenced || !!connection?.blocked || hasRoomRestrictions(room),
      unread: number(sub.unread), alert: sub.alert === true, mentions: number(sub.userMentions) + number(sub.groupMentions),
      lastRead: time(sub.ls), lastTime: time(room.lm) || time(last.ts) || time(room.ts),
      ...roomPreview(latest, hidden),
      threadUnread: [...new Set(strings(sub.tunread))],
      threadMentions: [...new Set([...strings(sub.tunreadUser), ...strings(sub.tunreadGroup)])],
      members: number(room.usersCount) || strings(room.usernames).length,
    })
  }
  return result.sort((a, b) => b.lastTime - a.lastTime)
}
