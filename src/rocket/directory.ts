import type { Directory, DirectoryScope, DirectorySort, Room, RoomParent, RoomPreview, RoomResult } from '../domain/model'
import { ClientError } from '../domain/errors'
import { array, decodeMessages, decodeUser, number, object, rows, string, type Json } from './decode'
import type { Transport } from './transport'

function decodeRoom(row: Json, hidden = false): RoomResult[] {
  const id = string(row._id)
  const name = string(row.name) || string(row.fname)
  if (!id || !name || (row.archived && !hidden) || (row.t === 'd' && !hidden)) return []
  return [{
    type: row.t === 'p' || row.t === 'd' || row.t === 'c' ? row.t : undefined,
    id, name, title: string(row.fname) || name, topic: string(row.topic), archived: row.archived === true, hidden, direct: row.t === 'd',
    team: row.teamMain === true, locked: row.joinCodeRequired === true, members: number(row.usersCount),
  }]
}

export class RoomDirectory {
  readonly hidden = new Map<string, RoomResult>()
  private readonly hiddenTeams = new Map<string, string>()
  private readonly publicTeams = new Map<string, { until: number; room?: RoomParent }>()

  constructor(private readonly api: Transport, private readonly userId: string) {}

  index(source: Json[], subscriptions: Json[]) {
    this.hidden.clear()
    this.hiddenTeams.clear()
    this.publicTeams.clear()
    const rooms = new Map(source.map(r => [r._id, r]))
    for (const sub of subscriptions) {
      if (sub.open !== false || !sub.rid) continue
      const room = rooms.get(sub.rid)
      const [entry] = decodeRoom({ ...room, ...sub, _id: sub.rid, name: sub.name || room?.name, fname: sub.fname || room?.fname }, true)
      if (!entry) continue
      this.hidden.set(entry.id, entry)
      const team = string(room?.teamId) || string(sub.teamId)
      if (team && entry.team) this.hiddenTeams.set(team, entry.id)
    }
  }

  async parent(room: Room): Promise<RoomParent | undefined> {
    const teamId = !room.teamMain && !room.parentId && room.teamId
    const id = room.parentId || (teamId && this.hiddenTeams.get(teamId))
    if (id) {
      const row = this.hidden.get(id)
      if (row && !row.archived && id !== room.id) return { id, title: row.title, name: row.name, access: 'hidden' }
      return
    }
    if (!teamId) return
    const cached = this.publicTeams.get(teamId)
    if (cached && cached.until > Date.now()) return cached.room
    const result: { until: number; room?: RoomParent } = { until: Date.now() + 60000 }
    this.publicTeams.set(teamId, result)
    const team = object((await this.api.get('teams.info', { teamId })).teamInfo)
    const name = string(team.name)
    const main = string(team.roomId)
    // Administrators can see private teams they never joined. Never offer these as public links.
    if (team._id !== teamId || team.type !== 0 || !name || !main || main === room.id) return
    result.room = { id: main, title: name, name, access: 'public' }
    return result.room
  }

  async find(query: string, scope: DirectoryScope, offset: number, sort?: DirectorySort): Promise<Directory> {
    const term = query.trim().replace(/^[@#]/, '')
    const hidden = [...this.hidden.values()].filter(item => !!item.archived === (scope === 'archived') &&
      (item.title + ' ' + item.name).toLowerCase().includes(term.toLowerCase()))
    if (scope === 'hidden' || scope === 'archived') return { users: [], rooms: hidden }
    if (scope !== 'all') return this.browse(term, scope, offset, sort)
    if (!term) return { users: [], rooms: [] }
    try {
      const match = await this.api.get('spotlight', { query: term, type: JSON.stringify({ users: true, rooms: true }) })
      const rooms = array(match.rooms).map(object).flatMap(row => decodeRoom(row)).filter(room => !this.hidden.has(room.id))
      const users = array(match.users).filter(user => object(user)._id).map(decodeUser)
      return { users, rooms: [...hidden, ...rooms] }
    } catch (error) {
      if (!(error instanceof ClientError && error.reason === 'unsupported')) throw error
      const [{ users }, { rooms }] = await Promise.all([this.browse(term, 'users', 0), this.browse(term, 'channels', 0)])
      return { users, rooms: [...hidden, ...rooms.filter(entry => !this.hidden.has(entry.id))] }
    }
  }

  private async browse(text: string, scope: Exclude<DirectoryScope, 'all' | 'hidden' | 'archived'>, offset: number, sort?: DirectorySort) {
    const people = scope === 'users' || scope === 'external'
    const result = await this.api.get('directory', {
      text: text || undefined, offset, count: 25, sort: JSON.stringify({ [sort?.field ?? 'name']: sort?.order ?? 1 }),
      type: people ? 'users' : scope, workspace: scope === 'external' ? 'external' : 'local',
    })
    const entries = rows(result.result)
    const count = entries.length
    const users = people ? entries.filter(user => user._id && user.username).map(decodeUser) : []
    const rooms = people ? [] : entries.flatMap(row => decodeRoom(row, this.hidden.has(string(row._id))))
    return { users, rooms, next: count && offset + count < number(result.total) ? offset + count : undefined }
  }

  async preview(rid: string): Promise<RoomPreview> {
    const room = object((await this.api.get('rooms.info', { roomId: rid })).room)
    if (room._id !== rid || room.t !== 'c') throw new ClientError('denied')
    const result: RoomPreview = {
      topic: string(room.topic), description: string(room.description), announcement: string(room.announcement),
      code: room.joinCodeRequired === true, messages: [],
    }
    if (result.code || room.encrypted) return result
    try {
      const history = await this.api.get('channels.history', { roomId: rid, count: 10 })
      result.messages = decodeMessages(history.messages, this.userId, rid)
        .filter(row => !row.encrypted && !row.system && row.text).sort((a, b) => a.time - b.time)
    } catch (error) {
      if (!(error instanceof ClientError && ['denied', 'unsupported', 'missing'].includes(error.reason))) throw error
    }
    return result
  }
}
