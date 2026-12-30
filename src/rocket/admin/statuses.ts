import type { Verification } from '../../domain/profile'
import type { Preset, PresetApi, ServiceStatus, Visibility } from '../../domain/admin/statuses'
import { ClientError } from '../../domain/errors'
import { required, string, strings } from '../json'
import { publicSettings } from '../public-settings'
import { proof } from '../security'
import type { Transport } from '../transport'
import { page } from './common'

export class Statuses implements PresetApi {
  constructor(private readonly api: Transport, private readonly invalidate: () => void) {}

  async broadcastDisabled() {
    const key = 'Presence_broadcast_disabled'
    const value = (await publicSettings(this.api, [key])).find(row => row._id === key)?.value
    return typeof value === 'boolean' ? value : undefined
  }

  async service(): Promise<ServiceStatus> {
    const [{ current, max }, disabled] = await Promise.all([
      this.api.get('presence.getConnections'), this.broadcastDisabled(),
    ])
    if (typeof current !== 'number' || typeof max !== 'number' || !Number.isSafeInteger(current) ||
      !Number.isSafeInteger(max) || current < 0 || max < 0) throw new ClientError('invalid')
    return { current, peak: max, disabled }
  }

  async enableBroadcast(verification?: Verification) {
    await this.api.post('presence.enableBroadcast', {}, await proof(verification))
  }

  async users(query: string, offset: number) {
    const data = await this.api.get('users.listStatusVisibility', { searchTerm: query.trim(), offset, count: 25 })
    return page<Visibility>(data, 'users', row => ({
      id: required(row._id), name: string(row.name), username: required(row.username),
      message: string(row.statusText), enabled: row.presenceDisabledByAdmin !== true,
      hidden: strings(row.statusVisibilityDeniedByAdmin),
    }))
  }
  async visibility(item: Visibility, changeMessage: boolean, verification?: Verification) {
    await this.api.post('users.update', { userId: item.id, data: {
      presenceDisabledByAdmin: !item.enabled, statusVisibilityDeniedByAdmin: item.hidden,
      ...(changeMessage ? { statusText: item.message } : {}),
    } }, await proof(verification))
  }

  async list(name: string, offset: number) {
    const data = await this.api.get('custom-user-status.list', { name: name.trim() || undefined, offset, count: 50 })
    return page<Preset>(data, 'statuses', row => ({
      id: required(row._id), name: required(row.name),
      status: row.statusType === 'away' || row.statusType === 'busy' || row.statusType === 'offline' ? row.statusType : 'online',
    }))
  }
  async save(item: Preset) {
    if (!item.name.trim()) throw new ClientError('invalid')
    await this.api.post(item.id ? 'custom-user-status.update' : 'custom-user-status.create', {
      _id: item.id || undefined, name: item.name.trim(), statusType: item.status,
    })
    this.invalidate()
  }
  async remove(id: string) {
    await this.api.post('custom-user-status.delete', { customUserStatusId: id })
    this.invalidate()
  }
}
