import { shallowReactive, shallowRef } from 'vue'
import { effectiveReadOnly, hasPermission, type Permission } from '../../domain/permissions'
import { linkableChannel, managementRights, validEdit, type TeamCandidate, type TeamMemberChannel, type TeamLinkReview, type RoomPatch, type RoomOperation, type TeamChannelChange, type RoomExport } from '../../domain/room-settings'
import { memberActions, type MemberAction } from '../../domain/members'
import type { Room, User } from '../../domain/model'
import { ClientError } from '../../domain/errors'
import { validPrune, type RoomApi, type RoomNotifications, type RoomPrune, type RoomRoles, type RoomSound } from '../../domain/room-tools'
import type { Workspace } from '../sessions/workspace'

type Session = Pick<Workspace, 'state' | 'room' | 'user' | 'server' | 'online' | 'findRoom' | 'closedSession' |
  'invalidateRoomMedia' | 'disk' | 'client' | 'feeds' | 'refreshRooms' | 'error'>

const builtInSounds: RoomSound[] = ['chime', 'door', 'beep', 'chelle', 'ding', 'droplet', 'highbell', 'seasons', 'telephone',
  'outbound-call-ringing', 'call-ended', 'dialtone', 'ringtone'].map(id => ({
  id, name: id.charAt(0).toUpperCase() + id.slice(1).replaceAll('-', ' '), path: '/sounds/' + id + '.mp3',
}))

export class RoomManagement {
  private readonly cache = shallowReactive(new Map<string, { roles: RoomRoles; until: number }>())
  private readonly pending = new Map<string, Promise<void>>()
  private readonly permission = shallowRef(new Map<string, Permission>())
  private readonly awaitingInitialRights = shallowRef(false)
  private pendingPermissions?: Map<string, Permission>
  private checked = 0
  private soundList?: Promise<RoomSound[]>
  private readonly soundCache = new Map<string, Promise<Blob>>()
  private readonly pruning = new Set<string>()

  constructor(private readonly api: RoomApi | undefined, private readonly session: Session) {}

  forget(rid: string) {
    this.cache.delete(rid)
    this.pending.delete(rid)
  }

  rolesFor(rid: string, id: string) {
    const roles = this.cache.get(rid)?.roles
    if (roles) return roles.get(id) ?? []
    return this.session.user.id === id ? this.session.findRoom(rid)?.roles ?? [] : []
  }

  allowed(action: string, room?: Room, fallback = false) {
    return hasPermission(this.permission.value, action, this.session.user, room, !this.awaitingInitialRights.value && fallback)
  }

  allowedAsOwner(action: string) {
    return this.permission.value.get(action)?.roles.includes('owner') || this.allowed(action, undefined, true)
  }

  canManageEncryption(room: Room, reset = false) {
    if (room.type === 'c' || room.type === 'l' || room.federated || room.abac || room.abacLocked || room.archived || !this.session.online || !this.session.server.encryption?.enabled) return false
    const allowed = this.allowed('toggle-room-e2e-encryption', room)
    // The reset endpoint checks this permission even for direct rooms.
    if (reset) return allowed && room.encrypted && room.keyState === 'waiting' &&
      this.session.client.encryption?.canResetRoomKey?.(room.id) === true
    return room.type === 'd' || allowed && this.allowed('edit-room', room)
  }

  canLeave(room: Room) {
    return room.type !== 'l' && (room.type === 'd' || !!room.teamMain || this.allowed('leave-' + room.type, room, true))
  }

  canDiscuss(room: Room, author = this.session.user.id) {
    return !room.archived && !room.readOnly && !room.parentId && !room.federated && room.type !== 'l' &&
      this.allowed(author === this.session.user.id ? 'start-discussion' : 'start-discussion-other-user', room, true)
  }

  canInvite(room: Room) {
    if (room.type === 'd' || room.type === 'l' || room.abacLocked || room.archived || !this.session.online) return false
    if (room.federated || room.abac) return false
    return room.teamMain ? this.allowed('add-team-member', room, true) || this.allowed('edit-team-member', room)
      : this.allowed('add-user-to-joined-room', room, true) || this.allowed('add-user-to-any-' + room.type + '-room', room)
  }

  canInviteLink(room: Room) {
    if (!this.session.client.people || !this.session.online || room.abacLocked || room.archived) return false
    if (room.federated || room.abac) return false
    return room.type !== 'd' && room.type !== 'l' && this.allowed('create-invite-links', room)
  }

  actionsFor(room: Room, target: User, banned = false): MemberAction[] {
    if (!this.session.online || !this.session.client.people) return []
    return memberActions(room, this.session.user, target, key => this.allowed(key, room), banned)
  }

  private memberScope(room: Room, userId: string, deleting: boolean) {
    const { api, current } = this.writable(room)
    if (!current.teamMain || !current.teamId || !userId || current.title !== room.title ||
      userId !== this.session.user.id && (deleting || !this.allowed('view-all-team-channels', current) ||
        !this.allowed('edit-team-member', current))) throw new ClientError('denied')
    return api
  }

  async memberChannels(room: Room, userId: string, deleting: boolean, offset: number) {
    const page = await this.memberScope(room, userId, deleting).memberChannels(room, userId, deleting, offset)
    this.memberScope(room, userId, deleting)
    return page
  }

  async checkedChannels(room: Room, userId: string, selected: TeamMemberChannel[], deleting = false) {
    const ids = new Set<string>()
    for (const offset of new Set(selected.map(item => item.offset))) {
      const page = await this.memberChannels(room, userId, deleting, offset)
      for (const item of selected) {
        if (item.offset !== offset) continue
        const current = page.items.find(entry => entry.id === item.id)
        if (!current || current.title !== item.title || current.privateRoom !== item.privateRoom ||
          !deleting && current.lastOwner) throw new ClientError('conflict', 'errors.teamChannelsChanged')
        ids.add(item.id)
      }
    }
    return [...ids]
  }

  async changeMember(rid: string, user: User, action: MemberAction, enable: boolean, reason?: string,
    approval?: { active: () => boolean; channels?: TeamMemberChannel[] }) {
    const { client, room } = this.session
    if (!client.people || !room || room.id !== rid || !this.actionsFor(room, user, action === 'unban').includes(action)) {
      throw new ClientError('denied')
    }
    let channels: string[] = []
    if (approval?.channels?.length) {
      if (action !== 'remove' || !room.teamMain || user.id === this.session.user.id) throw new ClientError('denied')
      channels = await this.checkedChannels(room, user.id, approval.channels)
      if (!approval.active() || !this.actionsFor(room, user).includes(action)) throw new ClientError('denied')
    }
    try {
      await client.people.perform(room, user.id, action, enable, reason, channels)
    } catch (error) {
      // Rocket.Chat removes team membership before it processes the selected channels.
      if (channels.length && !this.session.closedSession) {
        this.forget(rid)
        await this.session.refreshRooms()
      }
      throw error
    }
    if (action === 'report' || this.session.closedSession) return
    this.forget(rid)
    await this.session.refreshRooms()
    if (!this.session.closedSession && this.session.room?.id === rid) await this.load(rid)
  }

  rights(room: Room) {
    const team = room.teamId ? this.session.state.rooms.find(r => r.teamMain && r.teamId === room.teamId) : undefined
    return managementRights(room, (permission, inRoom) => this.allowed(permission, inRoom), team)
  }

  private writable(room: Room) {
    const current = this.session.room
    if (!current || current.id !== room.id || current.type !== room.type || current.teamId !== room.teamId ||
      this.session.closedSession || !this.session.online) throw new ClientError('denied')
    return { current, rights: this.rights(current), api: this.active(current.id) }
  }

  async edit(room: Room, patch: RoomPatch) {
    const { current, rights, api } = this.writable(room)
    if (!validEdit(current, rights, patch) || patch.retention && !this.session.server.retention) throw new ClientError('denied')
    await api.edit(current, patch)
    if (!this.session.closedSession) await this.session.refreshRooms()
  }

  async operate(room: Room, operation: RoomOperation, channels: TeamMemberChannel[], review: {
    name: string
  }) {
    if ((operation === 'delete' || channels.length) && (review.name !== room.title || room.title !== this.session.room?.title)) {
      throw new ClientError('denied')
    }
    if (channels.length && operation !== 'toChannel' && operation !== 'delete') throw new ClientError('denied')
    const ids = channels.length ? await this.checkedChannels(room, this.session.user.id, channels, true) : []
    if (operation === 'toChannel' || operation === 'toTeam') {
      const { current, rights } = this.writable(room)
      if (!rights.operations.includes(operation)) throw new ClientError('denied')
      if (room.abac || current.abac) throw new ClientError('denied')
      const fresh = await this.info(room.id)
      if (fresh.abac || this.session.room?.abac ||
        (fresh.name && fresh.name !== room.title) || room.title !== this.session.room?.title) {
        throw new ClientError('conflict', 'errors.classificationChanged')
      }
    }
    const { current, rights, api } = this.writable(room)
    if (!rights.operations.includes(operation) || channels.length && (!current.teamMain || !current.teamId)) throw new ClientError('denied')
    if (current.title !== room.title) throw new ClientError('conflict', 'errors.teamChannelsChanged')
    await api.operate(current, operation, ids)
    if (!this.session.closedSession) await this.session.refreshRooms()
  }

  private teamAction(team: Room, kind: TeamChannelChange['kind']) {
    const current = this.session.findRoom(team.id)
    const { room } = this.session
    const action = { attach: 'move-room-to-team', detach: 'remove-team-channel', default: 'edit-team-channel' }[kind]
    if (!room || !current?.teamMain || !current.teamId || team.teamId !== current.teamId || room.teamId !== current.teamId ||
      current.archived || current.abac || current.federated || this.session.closedSession || !this.session.online || !this.allowed(action, current)) throw new ClientError('denied')
    return { api: this.active(room.id), teamId: current.teamId, rid: room.id }
  }

  teamCandidates(team: Room, name: string) {
    return this.teamAction(team, 'attach').api.teamCandidates(name)
  }

  reviewLink(team: Room, candidate: TeamCandidate): TeamLinkReview {
    this.teamAction(team, 'attach')
    const room = this.session.findRoom(candidate.id)
    if (candidate.abac || room && !linkableChannel(room)) throw new ClientError('denied')
    return { ...candidate, hidden: !room }
  }

  private assertLink(review: TeamLinkReview) {
    const channel = this.session.findRoom(review.id)
    if (review.abac || !channel && !review.hidden || channel && (!linkableChannel(channel) || channel.title !== review.title ||
      channel.name !== review.name)) throw new ClientError('conflict', 'errors.classificationChanged')
  }

  private async checkLink(api: RoomApi, review: TeamLinkReview) {
    this.assertLink(review)
    if (review.hidden) {
      const match = (await api.teamCandidates(review.name)).find(row => row.id === review.id)
      if (!match || match.title !== review.title || match.abac && !review.abac) throw new ClientError('conflict', 'errors.classificationChanged')
    }
    const details = await api.info(review.id)
    if (details.abac || details.name !== review.title) throw new ClientError('conflict', 'errors.classificationChanged')
  }

  async manageChannel(team: Room, change: TeamChannelChange, reviews: TeamLinkReview[] = []) {
    const { teamId, api, rid } = this.teamAction(team, change.kind)
    if (change.kind === 'attach') {
      if (!change.ids.length || reviews.length !== change.ids.length || new Set(change.ids).size !== reviews.length ||
        reviews.some((review, index) => review.id !== change.ids[index])) throw new ClientError('denied')
      for (const review of reviews) {
        await this.checkLink(api, review)
        if (this.teamAction(team, 'attach').rid !== rid) throw new ClientError('cancel')
      }
      for (const review of reviews) this.assertLink(review)
    } else if (change.id === team.id || (this.session.findRoom(change.id) && this.session.findRoom(change.id)?.teamId !== teamId)) {
      throw new ClientError('denied')
    }
    await api.teamChannel(teamId, change)
    if (!this.session.closedSession) await this.session.refreshRooms()
  }

  async exportHistory(room: Room, request: RoomExport) {
    const { current, rights, api } = this.writable(room)
    if (!rights.export || request.method === 'email' && (!request.ids.length || request.ids.some(id =>
      !this.session.feeds.get(room.id).some(message => message.id === id && !message.encrypted && !message.private)))) throw new ClientError('denied')
    await api.exportHistory(current.id, request)
  }

  get canPrune() {
    const { room } = this.session
    return !!room && room.type !== 'l' && !room.federated && !room.abac && !room.abacLocked && !room.archived && this.session.online &&
      this.allowed('clean-channel-history', room)
  }

  get permissions() {
    return [...this.permission.value.values()].filter(item => !item.removed).sort((a, b) => a.id.localeCompare(b.id))
  }

  updatePermission(item: Permission) {
    if (this.session.closedSession) return
    const next = new Map(this.permission.value)
    next.set(item.id, item)
    this.pendingPermissions?.set(item.id, item)
    this.permission.value = next
    if (item.id === 'post-readonly') this.reapply()
  }

  reapply() {
    for (const room of this.session.state.rooms) this.apply(room)
  }

  permissionSaved(permission: Permission, role: string, grant: boolean) {
    for (const id of [permission.id, permission.group]) {
      const row = id && this.permission.value.get(id)
      if (!row || row.removed || row.roles.includes(role) === grant) continue
      this.updatePermission({ ...row, roles: grant ? [...row.roles, role] : row.roles.filter(id => id !== role) })
    }
  }

  async loadPermissions(force = false) {
    if (!this.api || this.pendingPermissions || !force && Date.now() < this.checked) return
    const changes = new Map<string, Permission>()
    this.pendingPermissions = changes
    this.awaitingInitialRights.value = !this.checked
    try {
      const table = await this.api.permissions()
      if (this.session.closedSession) return
      // Stream updates can arrive while a REST snapshot is in flight.
      for (const [id, row] of changes) table.set(id, row)
      this.permission.value = table
      this.checked = Date.now() + 120000
    } catch (error) {
      this.checked = Date.now() + 60000
      if (force) throw error
      this.session.error(error, true)
    } finally {
      this.pendingPermissions = undefined
      this.awaitingInitialRights.value = false
      if (!this.session.closedSession) this.reapply()
    }
  }

  apply(room: Room) {
    if (room.abac === undefined && room.abacLocked) room.abac = true
    if (room.restricted === undefined) return
    const fallback = this.session.user.roles?.includes('admin') || room.roles?.some(role => role === 'owner' || role === 'moderator')
    room.abacLocked = !!room.abac
    room.readOnly = !!room.abacLocked || effectiveReadOnly(room, this.allowed('post-readonly', room, fallback))
  }

  async load(rid: string) {
    const room = this.session.findRoom(rid)
    if (!room || !this.api || !this.session.online) return
    if (room.type === 'd' || room.type === 'l' || (this.cache.get(rid)?.until ?? 0) > Date.now()) return
    if (this.pending.has(rid)) return this.pending.get(rid)
    const task = this.api.roles(rid).then(roles => {
      if (this.pending.get(rid) !== task || this.session.closedSession || !this.session.findRoom(rid)) return
      this.cache.set(rid, { roles, until: Date.now() + 300000 })
      if (this.cache.size > 64) this.cache.delete(this.cache.keys().next().value!)
    }).catch(error => this.session.error(error, true)).finally(() => {
      if (this.pending.get(rid) === task) this.pending.delete(rid)
    })
    this.pending.set(rid, task)
    return task
  }

  private active(rid: string) {
    if (!this.api || !this.session.online || this.session.room?.id !== rid) throw new ClientError('denied')
    return this.api
  }

  async info(rid: string) {
    const details = await this.active(rid).info(rid)
    const room = this.session.room
    if (room?.id !== rid || this.session.closedSession) throw new ClientError('cancel')
    if (details.abac) {
      room.abac = true
      this.apply(room)
    }
    return details
  }

  invalidateSounds() {
    this.soundList = undefined
    this.soundCache.clear()
  }

  sounds() {
    if (!this.api || !this.session.online) return Promise.resolve(builtInSounds)
    return this.soundList ??= this.api.sounds().then(sounds => [
      ...builtInSounds, ...sounds.filter(s => !builtInSounds.some(stock => stock.id === s.id)),
    ]).catch(() => { this.soundList = undefined; return builtInSounds })
  }

  async play(id: string, active: () => boolean, volume = 1) {
    const sound = builtInSounds.find(item => item.id === id) ?? (await this.sounds()).find(item => item.id === id)
    if (!sound || !active() || volume <= 0) return
    let asset = this.soundCache.get(id)
    if (!asset) {
      asset = this.session.client.asset(sound.path, 5 * 1024 * 1024).catch(error => {
        this.soundCache.delete(id)
        throw error
      })
      if (this.soundCache.size >= 6) this.soundCache.delete(this.soundCache.keys().next().value!)
      this.soundCache.set(id, asset)
    }
    const file = await asset
    if (!active()) return
    const href = URL.createObjectURL(file)
    const audio = new Audio(href)
    audio.volume = Math.min(volume, 1)
    let released = false
    const release = () => {
      if (released) return
      released = true
      clearTimeout(timer)
      audio.onended = audio.onerror = null
      audio.pause()
      URL.revokeObjectURL(href)
    }
    const timer = setTimeout(release, 15000)
    audio.onended = audio.onerror = release
    try { await audio.play() } catch (error) { release(); throw error }
    if (!active()) release()
    return release
  }

  async save(rid: string, preferences: RoomNotifications) {
    await this.active(rid).notifications(rid, preferences)
    const room = this.session.findRoom(rid)
    if (this.session.closedSession || !room) return
    room.notifications = { ...preferences }
    room.muted = !preferences.enabled
    await this.session.disk?.saveRooms(this.session.state.rooms).catch(e => this.session.error(e, true))
  }

  async prune(rid: string, request: RoomPrune) {
    if (!this.canPrune || !validPrune(request) || this.pruning.has(rid)) throw new ClientError('denied')
    const api = this.active(rid)
    this.pruning.add(rid)
    try {
      const count = await api.prune(rid, request)
      if (!count || this.session.closedSession || !this.session.findRoom(rid)) return count
      // The endpoint returns only a count. Invalidate this room instead of guessing deleted IDs from dates.
      this.session.feeds.reset(rid)
      this.session.invalidateRoomMedia(rid)
      await this.session.disk?.forgetRoom(rid).catch(e => this.session.error(e))
      if (this.session.online) {
        await this.session.refreshRooms().catch(e => this.session.error(e))
        if (this.session.room?.id === rid) await this.session.feeds.refresh(rid)
      }
      return count
    } finally { this.pruning.delete(rid) }
  }
}
