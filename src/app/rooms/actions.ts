import { shallowReactive } from 'vue'
import type { Client, RelatedKind, Room, RoomCreation } from '../../domain/model'
import type { Workspace } from '../sessions/workspace'

type Rooms = Pick<Client, 'find' | 'join' | 'direct' | 'invite' | 'create' | 'leave' | 'members' | 'files' | 'related' | 'mute' | 'favorite' | 'read' | 'serverTime'>

export class RoomActions {
  readonly activeReads = shallowReactive(new Set<string>())
  private unreadUntilReopen = ''

  constructor(
    private readonly api: Rooms,
    private readonly session: Pick<Workspace, 'refreshRooms' | 'navigate' | 'findRoom' | 'closedSession' |
      'state' | 'disk' | 'error' | 'online'>,
  ) {}

  resetReadBarrier(rid?: string) {
    if (!rid || this.unreadUntilReopen === rid) this.unreadUntilReopen = ''
  }

  async read(room: Room, value: boolean, source: 'manual' | 'visible' = 'manual') {
    if (!this.session.online || this.activeReads.has(room.id) || room.encrypted && room.keyState !== 'ready') return
    if (source === 'visible' && this.unreadUntilReopen === room.id) return
    this.activeReads.add(room.id)
    try {
      await this.api.read(room.id, value)
      const current = this.session.findRoom(room.id)
      if (!current || this.session.closedSession) return
      if (this.session.state.current === room.id) this.unreadUntilReopen = value ? '' : room.id
      Object.assign(current, { unread: value ? 0 : 1, mentions: 0, alert: !value, lastRead: value ? this.api.serverTime?.() ?? Date.now() : 0 })
      await this.session.disk?.saveRooms(this.session.state.rooms)
    } catch (error) { this.session.error(error, value) }
    finally { this.activeReads.delete(room.id) }
  }

  async toggle(room: Room, flag: 'favorite' | 'muted') {
    const value = !room[flag]
    if (flag === 'favorite') await this.api.favorite(room.id, value)
    else await this.api.mute(room.id, value)
    const current = this.session.findRoom(room.id)
    if (current) current[flag] = value
    await this.session.disk?.saveRooms(this.session.state.rooms)
  }

  find(query: string) { return this.api.find(query.trim()) }
  create(request: RoomCreation) { return this.api.create(request) }
  members(room: Room, offset: number) { return this.api.members(room, offset) }
  files(room: Room, offset: number) { return this.api.files(room, offset) }
  related(room: Room, kind: RelatedKind, offset: number) { return this.api.related(room, kind, offset) }

  async enter(target: { username: string } | { rid: string }, active: () => boolean) {
    const rid = 'username' in target ? await this.api.direct(target.username) : target.rid
    if (!rid || !active() || this.session.closedSession) return false
    if ('rid' in target && !this.session.findRoom(rid)) await this.api.join(rid)
    if (!active() || this.session.closedSession) return false
    await this.session.navigate(rid)
    return active() && !this.session.closedSession
  }

  async invite(room: Room, id: string) {
    await this.api.invite(room, id)
    if (!this.session.closedSession) await this.session.refreshRooms()
  }

  async leave(room: Room) {
    await this.api.leave(room)
    if (!this.session.closedSession) await this.session.refreshRooms()
  }
}
