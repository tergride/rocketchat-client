import { ClientError } from '../../domain/errors'
import { visiblePermission, type Role, type RoleApi } from '../../domain/admin/roles'
import { required, rows, string } from '../json'
import type { Transport } from '../transport'
import { page, pageSize } from './common'

function scope(role: Role, room: string) {
  if (role.room && !room) throw new ClientError('invalid')
  return role.room ? room : undefined
}

export class Roles implements RoleApi {
  constructor(private readonly api: Transport) {}

  async list() {
    return rows((await this.api.get('roles.list')).roles)
      .filter(row => row.scope === 'Users' || row.scope === 'Subscriptions')
      .map(row => ({
        id: required(row._id), name: required(row.name), description: string(row.description),
        protected: row.protected !== false, room: row.scope === 'Subscriptions', mandatory2fa: row.mandatory2fa === true,
      })).sort((a, b) => a.name.localeCompare(b.name))
  }

  async members(role: Role, room: string, offset: number) {
    const data = await this.api.get('roles.getUsersInRole', { role: role.id, roomId: scope(role, room), offset, count: pageSize })
    return page(data, 'users', row => ({ id: required(row._id), name: string(row.name), username: string(row.username) }))
  }

  async membership(role: Role, room: string, username: string, add: boolean) {
    if (!username.trim()) throw new ClientError('invalid')
    const rid = scope(role, room)
    const fields = { roleId: role.id, username: username.trim() }
    if (add) await this.api.post('roles.addUserToRole', { ...fields, roomId: rid })
    else await this.api.post('roles.removeUserFromRole', { ...fields, scope: rid })
  }

  async permission(role: Role, id: string, grant: boolean) {
    if (!visiblePermission(id)) throw new ClientError('denied')
    await this.api.post(grant ? 'permissions.addRole' : 'permissions.removeRole', { role: role.id, permissionId: id })
  }

  async delete(role: Role) {
    if (role.protected) throw new ClientError('denied')
    await this.api.post('roles.delete', { roleId: role.id })
  }
}
