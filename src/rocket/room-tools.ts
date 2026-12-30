import type { Listing } from '../domain/admin/rooms'
import type { Room } from '../domain/model'
import type { RoomPatch, RoomOperation, TeamChannelChange, RoomExport } from '../domain/room-settings'
import { ClientError } from '../domain/errors'
import { pruneLimit, validPrune, type RoomApi, type RoomNotifications, type RoomPrune, type RoomRoles, type RoomSound } from '../domain/room-tools'
import { object, rows, string, strings, time } from './decode'
import type { Transport } from './transport'
import { RoleDirectory } from './role-directory'
import { hasRoomRestrictions } from './classification'
import { decodePermission } from './permission'

const bit = (yes: boolean) => yes ? '1' : '0'

export class RoomToolsApi implements RoomApi {
  constructor(private readonly api: Pick<Transport, 'get' | 'post'>, private readonly directory = new RoleDirectory(api)) {}

  badges(refresh: boolean) { return this.directory.badges(refresh) }

  async info(rid: string) {
    const response = await this.api.get('rooms.info', { roomId: rid })
    const room = object(response.room)
    if (room._id !== rid) throw new ClientError('denied')
    const creator = object(room.u)
    const retention = object(room.retention)
    return {
      abac: hasRoomRestrictions(room, response),
      name: string(room.fname) || string(room.name), isDefault: room.default === true, hasCode: !!room.joinCodeRequired,
      retention: {
        override: retention.overrideGlobal === true, enabled: retention.enabled === true,
        maxAge: Number.isSafeInteger(retention.maxAge) && Number(retention.maxAge) > 0 ? Number(retention.maxAge) : 30,
        keepPinned: retention.excludePinned !== false, keepThreads: retention.ignoreThreads !== false, filesOnly: retention.filesOnly === true,
      },
      description: string(room.description), topic: string(room.topic), announcement: string(room.announcement),
      created: time(room.ts), creator: string(creator.name) || string(creator.username), ownerId: string(creator._id),
      messages: typeof room.msgs === 'number' && Number.isSafeInteger(room.msgs) && room.msgs >= 0 ? room.msgs : undefined,
      readOnly: room.ro === true, broadcast: room.broadcast === true,
      team: string(object(response.team).name), parent: string(object(response.parent).fname) || string(object(response.parent).name),
    }
  }

  async restore(rid: string) {
    await this.api.post('rooms.changeArchivationState', { rid, action: 'unarchive' })
  }

  async edit(room: Room, patch: RoomPatch, listing?: Listing) {
    if (room.type === 'd') {
      if (patch.topic === undefined) throw new ClientError('denied')
      await this.api.post('dm.setTopic', { roomId: room.id, topic: patch.topic })
      return
    }
    const retention = patch.retention
    const response = await this.api.post('rooms.saveRoomSettings', {
      ...(listing && { default: listing.automatic, featured: listing.featured,
        favorite: { defaultValue: listing.automatic, favorite: listing.automatic && listing.favorite } }),
      rid: room.id, roomName: patch.name, roomTopic: patch.topic, roomAnnouncement: patch.announcement,
      roomDescription: patch.description, roomType: patch.type, readOnly: patch.readOnly,
      reactWhenReadOnly: patch.reactWhenReadOnly, roomAvatar: patch.avatar, systemMessages: patch.hidden,
      joinCode: patch.code, retentionOverrideGlobal: retention?.override, retentionEnabled: retention?.enabled,
      ...(retention?.override && retention.enabled && {
        retentionMaxAge: retention.maxAge, retentionExcludePinned: retention.keepPinned,
        retentionFilesOnly: retention.filesOnly, retentionIgnoreThreads: retention.keepThreads,
      }),
    })
    if (response.rid && response.rid !== room.id) throw new ClientError('invalid')
  }

  async operate(room: Room, operation: RoomOperation, channels: string[]) {
    const roomId = room.id
    if (operation === 'archive' || operation === 'unarchive') await this.api.post('rooms.changeArchivationState', { rid: roomId, action: operation })
    else if (operation === 'toTeam') {
      if (room.type === 'c') await this.api.post('channels.convertToTeam', { channelId: roomId })
      else await this.api.post('groups.convertToTeam', { roomId })
    } else if (room.teamMain && room.teamId) {
      await this.api.post(operation === 'toChannel' ? 'teams.convertToChannel' : 'teams.delete', { teamId: room.teamId, roomsToRemove: channels.length ? [...new Set(channels)] : undefined })
    } else if (operation === 'delete') await this.api.post('rooms.delete', { roomId })
    else throw new ClientError('denied')
  }

  async memberChannels(team: Room, userId: string, deleting: boolean, offset: number) {
    if (!team.teamMain || !team.teamId || !userId || !Number.isSafeInteger(offset) || offset < 0) throw new ClientError('invalid')
    const count = 50
    const response = await this.api.get('teams.listRoomsOfUser', {
      teamId: team.teamId, userId, offset, count, canUserDelete: deleting ? 'true' : undefined,
    })
    if (!Array.isArray(response.rooms)) throw new ClientError('invalid')
    const entries = rows(response.rooms)
    const items = entries.flatMap(row => {
      const id = string(row._id)
      const title = string(row.fname) || string(row.name)
      if (!id || !title || row.teamId !== team.teamId || row.teamMain || row.prid || row.archived ||
        id === team.id || row.t !== 'p' && row.t !== 'c') return []
      return [{ id, title, privateRoom: row.t === 'p', lastOwner: row.isLastOwner === true, offset }]
    })
    const more = typeof response.total === 'number' ? offset + entries.length < response.total : entries.length >= count
    return { items, next: entries.length && more ? offset + entries.length : undefined }
  }

  async teamCandidates(name: string) {
    const data = await this.api.get('rooms.autocomplete.availableForTeams', { name })
    return rows(data.items).flatMap(row => {
      const id = string(row._id)
      const slug = string(row.name)
      if (!id || !slug || row.t !== 'p' && row.t !== 'c' || row.prid || row.teamId || row.archived || row.federated) return []
      return [{ id, name: slug, title: string(row.fname) || slug, abac: hasRoomRestrictions(row) }]
    })
  }

  async teamChannel(teamId: string, change: TeamChannelChange) {
    if (change.kind === 'attach') {
      const result = await this.api.post('teams.addRooms', { teamId, rooms: change.ids })
      if (!Array.isArray(result.rooms) || result.rooms.length !== change.ids.length) throw new ClientError('denied')
    } else if (change.kind === 'detach') await this.api.post('teams.removeRoom', { teamId, roomId: change.id })
    else await this.api.post('teams.updateRoom', { roomId: change.id, isDefault: change.auto })
  }

  async exportHistory(rid: string, request: RoomExport) {
    const result = await this.api.post('rooms.export', request.method === 'file'
      ? { rid, type: 'file', format: request.format, dateFrom: request.from || undefined, dateTo: request.to || undefined }
      : { rid, type: 'email', messages: request.ids, toUsers: request.usernames, toEmails: request.addresses, subject: request.subject })
    if (strings(result.missing).length) throw new ClientError('missing')
  }

  async roles(rid: string) {
    const response = await this.api.get('rooms.roles', { rid })
    const result: RoomRoles = new Map()
    for (const record of rows(response.roles)) {
      const id = string(object(record.u)._id)
      if (!id || record.rid !== rid) continue
      result.set(id, [...new Set(strings(record.roles).filter(role => role.length <= 96))])
    }
    return result
  }

  async permissions() {
    const response = await this.api.get('permissions.listAll')
    return new Map(rows(response.update ?? response.permissions).map(row => {
      const item = decodePermission(row)
      return [item.id, item]
    }))
  }

  async notifications(rid: string, prefs: RoomNotifications) {
    await this.api.post('rooms.saveNotification', {
      roomId: rid,
      notifications: {
        disableNotifications: bit(!prefs.enabled), muteGroupMentions: bit(prefs.muteGroup),
        unreadAlert: prefs.unreadAlert ?? 'default',
        hideUnreadStatus: bit(!prefs.unread), hideMentionStatus: bit(!prefs.mentions),
        desktopNotifications: prefs.desktop, mobilePushNotifications: prefs.mobile, emailNotifications: prefs.email,
        audioNotificationValue: prefs.sound,
      },
    })
  }

  async sounds() {
    const result: RoomSound[] = []
    let offset = 0
    while (offset < 500) {
      const data = await this.api.get('custom-sounds.list', { count: 100, offset })
      const sounds = rows(data.sounds)
      for (const row of sounds) {
        const id = string(row._id)
        const extension = string(row.extension).toLowerCase()
        if (!/^[\w-]{1,128}$/.test(id) || !/^(?:mp3|wav|ogg|opus|m4a|webm|aac)$/.test(extension)) continue
        result.push({ id, name: string(row.name) || id, path: '/custom-sounds/' + id + '.' + extension })
      }
      offset += sounds.length
      if (!sounds.length || typeof data.total !== 'number' || offset >= data.total) break
    }
    return result
  }

  async prune(rid: string, request: RoomPrune) {
    if (!rid || !validPrune(request)) throw new ClientError('invalid')
    const response = await this.api.post('rooms.cleanHistory', {
      ...request, roomId: rid, limit: pruneLimit,
      oldest: new Date(request.oldest).toISOString(), latest: new Date(request.latest).toISOString(),
      ignoreDiscussionOrigin: request.ignoreDiscussion,
    })
    if (response._id !== rid || typeof response.count !== 'number' || !Number.isSafeInteger(response.count)
      || response.count < 0 || response.success !== true) throw new ClientError('invalid')
    return response.count
  }
}
