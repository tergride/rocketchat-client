import type { PublicRoleLabels } from '../domain/room-tools'
import { rows, string, strings, type Json } from './json'
import type { Transport } from './transport'

type Labels = Pick<PublicRoleLabels, 'global' | 'room'>

export class RoleDirectory {
  private labels?: Labels

  constructor(private readonly api: Pick<Transport, 'get'>) {}

  // Mandatory 2FA must always read a fresh list. Only display names may be reused.
  async read(): Promise<Json[]> {
    const list = rows((await this.api.get('roles.list')).roles)
    const labels: Labels = { global: new Map(), room: new Map() }
    for (const row of list) {
      const id = string(row._id)
      const label = string(row.description).trim()
      if (!id || !label) continue
      if (row.scope === 'Users') labels.global.set(id, label)
      if (row.scope === 'Subscriptions') labels.room.set(id, label.toLowerCase() === id ? id : label)
    }
    this.labels = labels
    return list
  }

  async badges(refresh: boolean): Promise<PublicRoleLabels> {
    if (refresh || !this.labels) await this.read()
    const { global, room } = this.labels!
    const users = new Map<string, string[]>()
    if (global.size) {
      const result = await this.api.get('roles.getUsersInPublicRoles')
      for (const user of rows(result.users)) {
        const id = string(user._id)
        const roles = strings(user.roles).filter(role => global.has(role))
        if (id && roles.length) users.set(id, roles)
      }
    }
    return { global, room, users }
  }
}
