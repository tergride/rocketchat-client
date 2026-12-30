import type { TeamMemberChannel } from '../../domain/room-settings'
import { ClientError } from '../../domain/errors'
import type { MemberFilter } from '../../domain/members'
import { hasUnread, canMarkRead } from '../../domain/room-list'
import { shallowReactive } from 'vue'
import type { Client, DirectoryScope, DirectorySort, FileFilter, RelatedKind, Room, RoomCreation } from '../../domain/model'
import type { Workspace } from '../sessions/workspace'

type Rooms = Pick<Client, 'find' | 'join' | 'direct' | 'invite' | 'create' | 'leave' | 'members' | 'files' | 'related' | 'mute' | 'favorite' | 'read' | 'hideRoom' | 'serverTime'>

export class RoomActions {
  readonly activeReads = shallowReactive(new Set<string>())
  private unreadUntilReopen = ''

  constructor(
    private readonly api: Rooms,
    private readonly session: Pick<Workspace, 'refreshRooms' | 'navigate' | 'findRoom' | 'closedSession' |
      'state' | 'disk' | 'error' | 'online' | 'updateNotices' | 'management' | 'user' | 'room'>,
  ) {}

  resetReadBarrier(rid?: string) {
    if (!rid || this.unreadUntilReopen === rid) this.unreadUntilReopen = ''
  }

  async read(room: Room, value: boolean, source: 'manual' | 'visible' = 'manual', from?: string) {
    if (source === 'visible' && this.unreadUntilReopen === room.id) return
    try {
      await this.updateRead(room, value, { from })
      if (from && !this.session.closedSession) await this.session.refreshRooms()
    } catch (error) { this.session.error(error, source === 'visible') }
  }

  private async updateRead(room: Room, value: boolean, options: { from?: string; threads?: boolean }) {
    if (!this.session.online || this.activeReads.has(room.id) || !canMarkRead(room)) return
    this.activeReads.add(room.id)
    const last = room.lastTime
    const checked = this.api.serverTime?.() ?? Date.now()
    const previous = this.unreadUntilReopen
    if (!value && this.session.state.current === room.id) this.unreadUntilReopen = room.id
    try {
      await this.api.read(room.id, value, options)
      const current = this.session.findRoom(room.id)
      if (!current || this.session.closedSession) return
      if (value && this.unreadUntilReopen === room.id) this.unreadUntilReopen = ''
      if (current.lastTime > last && value) return
      if (!options.from) Object.assign(current, { unread: value ? 0 : 1, mentions: 0, alert: !value, lastRead: value ? checked : 0 })
      if (options.threads) Object.assign(current, { threadUnread: [], threadMentions: [], threadCounts: [], threadsCheckedAt: checked })
      if (value) this.session.updateNotices(room.id, { kind: options.threads ? 'all' : 'room' })
      if (!options.threads) await this.session.disk?.saveRooms(this.session.state.rooms)
    } catch (error) {
      if (!value && this.unreadUntilReopen === room.id) this.unreadUntilReopen = previous
      throw error
    } finally { this.activeReads.delete(room.id) }
  }

  async markAll(ids: string[]) {
    try {
      for (const id of ids) {
        if (this.session.closedSession || !this.session.online) return
        const current = this.session.findRoom(id)
        if (current && hasUnread(current)) await this.updateRead(current, true, { threads: true })
      }
    } finally {
      if (!this.session.closedSession) await this.session.disk?.saveRooms(this.session.state.rooms)
    }
  }

  async hide(room: Room) {
    if (room.type === 'l') return
    if (room.type === 'd') await this.api.leave(room)
    else if (this.api.hideRoom) await this.api.hideRoom(room.id, true)
    else return
    if (!this.session.closedSession) await this.session.refreshRooms()
  }

  async toggle(room: Room, flag: 'favorite' | 'muted') {
    const value = !room[flag]
    if (flag === 'favorite') await this.api.favorite(room.id, value)
    else await this.api.mute(room.id, value)
    const current = this.session.findRoom(room.id)
    if (current) {
      current[flag] = value
      if (flag === 'muted' && current.notifications) current.notifications.enabled = !value
    }
    await this.session.disk?.saveRooms(this.session.state.rooms)
  }

  find(query: string, scope?: DirectoryScope, offset?: number, sort?: DirectorySort) { return this.api.find(query.trim(), scope, offset, sort) }
  create(request: RoomCreation) { return this.api.create(request) }
  members(room: Room, offset: number, options?: MemberFilter) { return this.api.members(room, offset, options) }
  files(room: Room, offset: number, query?: string, group?: FileFilter) { return this.api.files(room, offset, query, group) }
  related(room: Room, kind: RelatedKind, offset: number, query?: string) { return this.api.related(room, kind, offset, query) }

  async enter(target: { username: string | string[] } | { rid: string; code?: string; team?: boolean }, active: () => boolean) {
    const rid = 'username' in target ? await this.api.direct(target.username) : target.rid
    if (!rid || !active() || this.session.closedSession) return false
    if ('rid' in target && !this.session.findRoom(rid)) await this.api.join(rid, target.team, target.code)
    if (!active() || this.session.closedSession) return false
    await this.session.navigate(rid)
    return active() && !this.session.closedSession
  }

  async invite(room: Room, id: string | string[]) {
    await this.api.invite(room, id)
    if (!this.session.closedSession) await this.session.refreshRooms()
  }

  async leave(room: Room, channels: TeamMemberChannel[] = []) {
    const selected = channels.length ? await this.session.management.checkedChannels(room, this.session.user.id, channels) : []
    const current = this.session.room
    if (!current || this.session.closedSession || current.id !== room.id || current.teamId !== room.teamId ||
      current.teamMain !== room.teamMain || !this.session.management.canLeave(current) || !this.session.online) throw new ClientError('denied')
    try {
      await this.api.leave(current, selected)
    } finally {
      if (!this.session.closedSession) await this.session.refreshRooms()
    }
  }
}
