import type { AdminRooms, Listing, RoomDetail, RoomFilter, RoomRecord } from '../../domain/admin/rooms'
import { ClientError } from '../../domain/errors'
import type { Room } from '../../domain/model'
import type { RoomPatch } from '../../domain/room-settings'
import { hasRoomRestrictions } from '../classification'
import { number, object, required, rows, string, strings, time, type Json } from '../json'
import { RoomToolsApi } from '../room-tools'
import type { Transport } from '../transport'
import { page, pageSize, segment } from './common'

function row(data: Json): RoomRecord {
  const author = object(data.u)
  const kind = data.t
  const names = strings(data.usernames)
  return {
    id: required(data._id), archived: data.archived === true,
    type: data.teamMain ? 'teams' : data.prid ? 'discussions' : kind === 'c' || kind === 'p' || kind === 'd' ? kind : 'other',
    title: string(data.fname) || string(data.name) || names.join(' · ') || required(data._id),
    messages: number(data.msgs), members: number(data.usersCount) || names.length, creator: string(author.name) || string(author.username),
  }
}

export class Rooms implements AdminRooms {
  private readonly tools: RoomToolsApi
  constructor(private readonly api: Transport) { this.tools = new RoomToolsApi(api) }

  async list(query: string, type: RoomFilter | 'all', offset: number) {
    return page(await this.api.get('rooms.adminRooms', {
      filter: query.trim(), types: type === 'all' ? ['c', 'p', 'd', 'discussions', 'teams'] : [type], count: pageSize, offset,
    }), 'rooms', row)
  }

  async detail(id: string): Promise<RoomDetail> {
    const data = await this.api.get('rooms.adminRooms.getRoom', { rid: id })
    const record = row(data)
    if (record.id !== id) throw new ClientError('invalid')
    const info = {
      name: record.title, description: string(data.description), topic: string(data.topic), announcement: string(data.announcement),
      created: time(data.ts), creator: record.creator, ownerId: string(object(data.u)._id), messages: record.messages,
      readOnly: data.ro === true, broadcast: data.broadcast === true, isDefault: data.default === true, team: '', parent: '',
    }
    const result: RoomDetail = {
      ...record, info, listing: { automatic: !!info.isDefault, favorite: data.favorite === true, featured: data.featured === true },
    }
    if (data.t === 'c' || data.t === 'p') {
      result.room = {
        id, type: data.t, title: record.title, name: string(data.name), topic: info.topic, avatarTag: string(data.avatarETag),
        parentId: string(data.prid), teamId: string(data.teamId), teamMain: data.teamMain === true, archived: record.archived,
        abac: hasRoomRestrictions(data), federated: data.federated === true,
        encrypted: data.encrypted === true, readOnly: info.readOnly, broadcast: info.broadcast, reactWhenReadOnly: data.reactWhenReadOnly === true,
        members: record.members, favorite: false, muted: false, unread: 0, alert: false, mentions: 0,
        lastRead: 0, lastTime: info.created, lastText: '', threadUnread: [],
      }
    }
    return result
  }

  async save(room: Room, patch: RoomPatch, listing?: Listing) {
    if (room.type === 'd' || room.federated || room.abac || room.archived) throw new ClientError('denied')
    await this.tools.edit(room, patch, listing)
  }

  async act(room: Room, operation: 'archive' | 'unarchive' | 'delete') {
    if (room.type === 'd' || room.teamMain || room.federated || room.abac || room.teamId && operation === 'delete') throw new ClientError('denied')
    await this.tools.operate(room, operation, [])
  }

  async invitations() {
    return rows(await this.api.list('listInvites')).flatMap(data => {
      const id = string(data._id)
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return []
      return [{
        id, room: required(data.rid), created: time(data.createdAt), expires: time(data.expires),
        used: number(data.uses), limit: number(data.maxUses),
      }]
    }).sort((a, b) => b.created - a.created)
  }

  async revoke(id: string) { await this.api.remove('removeInvite/' + segment(id)) }
}
