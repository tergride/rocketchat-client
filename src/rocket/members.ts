import { ClientError } from '../domain/errors'
import { inviteDurations, inviteLimits, type MemberAction, type MemberApi, type UserDetails } from '../domain/members'
import type { Room, User } from '../domain/model'
import { array, decodeUser, object, string, time } from './decode'
import { offsetHours } from './json'
import type { Transport } from './transport'

export class RoomMembersApi implements MemberApi {
  constructor(private readonly api: Pick<Transport, 'get' | 'post'>, private readonly serverUrl: string) {}

  async isMember(roomId: string, userId: string) {
    const result = await this.api.get('rooms.isMember', { roomId, userId })
    if (typeof result.isMember !== 'boolean') throw new ClientError('invalid')
    return result.isMember
  }

  async details(person: Pick<User, 'id' | 'username'>): Promise<UserDetails> {
    const data = await this.api.get('users.info', person.id ? { userId: person.id } : { username: person.username })
    const row = object(data.user)
    const user = decodeUser(row)
    if (person.id ? user.id !== person.id : user.username.toLowerCase() !== person.username.toLowerCase()) throw new ClientError('invalid')
    const fields = Object.entries(object(row.customFields)).flatMap(([name, value]) =>
      ['string', 'number', 'boolean'].includes(typeof value) ? [{ name, value: String(value) }] : [])
    return {
      ...user, bio: string(row.bio), nickname: string(row.nickname), created: time(row.createdAt) || undefined, fields,
      email: string(object(array(row.emails)[0]).address) || undefined,
      utcOffset: offsetHours(row.utcOffset),
    }
  }

  async perform(room: Room, userId: string, action: MemberAction, enable: boolean, reason = '', channels: string[] = []) {
    const roomId = room.id
    if (action === 'report') {
      if (!reason.trim()) throw new ClientError('invalid')
      await this.api.post('moderation.reportUser', { userId, description: reason.trim() })
      return
    }
    if (action === 'block' && room.type === 'd' && userId === room.peerId && !room.directMembers) {
      await this.api.post('im.blockUser', { roomId, block: enable })
      return
    }
    if (room.type === 'd' || action === 'block') throw new ClientError('denied')
    if (action === 'ignore') {
      await this.api.get('chat.ignoreUser', { rid: roomId, userId, ignore: String(enable) })
      return
    }
    const group = room.type === 'c' ? 'channels.' : 'groups.'
    const params = { roomId, userId }
    if (action === 'remove' && room.teamMain && room.teamId) {
      await this.api.post('teams.removeMember', { teamId: room.teamId, userId, rooms: channels.length ? [...new Set(channels)] : undefined })
    } else if (action === 'remove') await this.api.post(group + 'kick', params)
    else if (action === 'mute') await this.api.post(enable ? 'rooms.muteUser' : 'rooms.unmuteUser', params)
    else if (action === 'ban' || action === 'unban') await this.api.post('rooms.' + action + 'User', params)
    else {
      const suffix = { owner: 'Owner', moderator: 'Moderator', leader: 'Leader' }[action]
      await this.api.post(group + (enable ? 'add' : 'remove') + suffix, params)
    }
  }

  async inviteLink(rid: string, days: number, maxUses: number) {
    if (!inviteDurations.includes(days) || !inviteLimits.includes(maxUses)) throw new ClientError('invalid')
    const invite = await this.api.post('findOrCreateInvite', { rid, days, maxUses })
    const token = string(invite._id)
    if (invite.rid !== rid || !/^[a-zA-Z0-9_-]{1,128}$/.test(token)) throw new ClientError('invalid')
    return this.serverUrl + '/invite/' + token
  }
}
