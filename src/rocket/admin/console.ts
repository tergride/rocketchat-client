import { Moderation } from './moderation'
import { Roles } from './roles'
import type { RocketStream } from '../realtime'
import { Settings } from './settings'
import { Statuses } from './statuses'
import { Rooms } from './rooms'
import { Resources } from './media'
import { Connections } from './connections'
import { Hooks } from './hooks'
import { Imports } from './imports'
import { Setup } from './setup'
import { metrics, type Administration, type AdminUser, type ServerInstance, type Statistics, type UserAction, type UserFields, type UserFilter } from '../../domain/admin/console'
import { ClientError } from '../../domain/errors'
import type { Verification } from '../../domain/profile'
import { array, object, required, rows, string, strings, time, type Json } from '../json'
import { proof } from '../security'
import type { Transport } from '../transport'
import { page, pageSize } from './common'

function user(row: Json): AdminUser {
  const primary = object(array(row.emails)[0])
  return {
    id: required(row._id), name: string(row.name), username: string(row.username),
    bio: string(row.bio), nickname: string(row.nickname),
    customFields: Object.fromEntries(Object.entries(object(row.customFields)).flatMap(([key, value]) => typeof value === 'string' ? [[key, value]] : [])),
    email: string(primary.address), verified: primary.verified === true, type: string(row.type),
    active: row.active === true, federated: row.federated === true, roles: strings(row.roles), lastLogin: time(row.lastLogin),
    required: row.requirePasswordChange === true, reason: string(row.reason),
  }
}

export class AdminConsole implements Administration {
  readonly setup: Setup
  readonly imports: Imports
  readonly hooks: Hooks
  readonly connections: Connections
  readonly media: Resources
  readonly rooms: Rooms
  readonly statuses: Statuses
  readonly roles: Roles
  readonly moderation: Moderation
  readonly configuration: Settings
  constructor(private readonly api: Transport, private readonly ownerId: string, invalidate: () => void,
    stream: () => RocketStream | undefined) {
    this.configuration = new Settings(api, stream)
    this.rooms = new Rooms(this.api)
    this.setup = new Setup(this.api)
    this.imports = new Imports(this.api)
    this.hooks = new Hooks(this.api)
    this.connections = new Connections(this.api)
    this.media = new Resources(this.api)
    this.statuses = new Statuses(this.api, invalidate)
    this.roles = new Roles(this.api)
    this.moderation = new Moderation(this.api, this.ownerId)
  }

  async instances(): Promise<ServerInstance[]> {
    const data = await this.api.get('instances.get')
    return rows(data.instances).map(item => {
      const row = object(item.instanceRecord)
      const status = object(item.currentStatus)
      if (typeof status.connected !== 'boolean') throw new ClientError('invalid')
      return {
        id: required(row._id), address: string(item.address),
        pid: typeof row.pid === 'number' && Number.isSafeInteger(row.pid) && row.pid > 0 ? row.pid : undefined,
        local: status.local === true, connected: status.connected, heartbeat: time(status.lastHeartbeatTime), created: time(row._createdAt),
      }
    })
  }

  async statistics(refresh = false): Promise<Statistics> {
    const data = await this.api.get('statistics', { refresh })
    const counts: Statistics['counts'] = {}
    for (const key of metrics) {
      const value = data[key]
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) counts[key] = value
    }
    return { counts, installedAt: time(data.installedAt), createdAt: time(data.createdAt ?? data._updatedAt) }
  }

  async users(search: string, filter: UserFilter, role: string, offset: number) {
    const data = await this.api.get('users.listByStatus', {
      searchTerm: search.trim(), offset, count: pageSize, sort: JSON.stringify({ username: 1 }),
      roles: role ? [role] : undefined,
      status: filter === 'all' ? undefined : filter === 'active' ? 'active' : 'deactivated',
      type: filter === 'pending' ? 'user' : undefined,
      inactiveReason: filter === 'pending' ? ['pending_approval'] : filter === 'deactivated' ? ['deactivated', 'idle_too_long'] : undefined,
    })
    return page(data, 'users', user)
  }

  async account(id: string) {
    const result = user(object((await this.api.get('users.info', { userId: id })).user))
    if (result.id !== id) throw new ClientError('invalid')
    return result
  }

  async smtpConfigured() {
    const { isSMTPConfigured } = await this.api.get('smtp.check')
    if (typeof isSMTPConfigured !== 'boolean') throw new ClientError('invalid')
    return isSMTPConfigured
  }

  private async requireMail() {
    if (!await this.smtpConfigured()) throw new ClientError('invalid', 'admin.mailOff')
  }

  async inviteByEmail(emails: string[]) {
    if (!emails.length || emails.some(email => !/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/u.test(email))) throw new ClientError('invalid')
    await this.requireMail()
    await this.api.post('sendInvitationEmail', { emails })
  }

  async setAvatar(userId: string, file: File) {
    if (!userId || userId === this.ownerId || !file.size || !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      throw new ClientError('invalid', 'accounts.avatarInvalid')
    }
    const current = await this.account(userId)
    if (current.federated || current.type === 'app') throw new ClientError('denied')
    await this.api.uploadAvatar(file, undefined, userId)
  }

  async saveUser(id: string, fields: UserFields, verification?: Verification) {
    if (id === this.ownerId) throw new ClientError('denied')
    const { temporaryPassword, ...data } = fields
    if (temporaryPassword) {
      const { recipient, previousEmail } = temporaryPassword
      if (data.password !== undefined || !/^[^\s,;<>@]+@[^\s,;<>@]+$/u.test(recipient) ||
        (data.email ?? (id ? previousEmail : undefined)) !== recipient) throw new ClientError('invalid')
      // Rocket.Chat reads the recipient from the request even when the address has not changed.
      data.email = recipient
      data.requirePasswordChange = true
    }
    if (id) {
      const current = await this.account(id)
      if (current.federated || current.type === 'app') throw new ClientError('denied')
      if (temporaryPassword && current.email !== temporaryPassword.previousEmail) throw new ClientError('invalid', 'admin.recipientChanged')
    }
    if (data.sendWelcomeEmail || temporaryPassword) await this.requireMail()
    const body = temporaryPassword ? { ...data, setRandomPassword: true } : data
    if (id) await this.api.post('users.update', { userId: id, data: body }, await proof(verification))
    // users.create requires a password field even for server-side generation.
    else await this.api.post('users.create', temporaryPassword ? { ...body, password: '' } : body, await proof(verification))
  }
  async act(target: AdminUser, action: UserAction, verification?: Verification) {
    const userId = target.id
    if (!userId || userId === this.ownerId || target.federated && action !== 'delete') throw new ClientError('denied')
    if (!target.active && (action === 'resetTOTP' || action === 'resetE2EKey')) throw new ClientError('denied')
    const factor = await proof(verification)
    if (action === 'activate' || action === 'deactivate') {
      await this.api.post('users.setActiveStatus', { userId, activeStatus: action === 'activate' }, factor)
    } else if (action === 'welcome') {
      if (!target.email) throw new ClientError('invalid')
      await this.requireMail()
      await this.api.post('users.sendWelcomeEmail', { email: target.email }, factor)
    } else {
      await this.api.post('users.' + action, { userId }, factor)
    }
  }
}
