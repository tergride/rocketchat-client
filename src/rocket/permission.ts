import type { Permission } from '../domain/permissions'
import { ClientError } from '../domain/errors'
import { required, string, strings, type Json } from './json'

export function decodePermission(row: Json, removed = false): Permission {
  const id = required(row._id)
  const roles = removed ? [] : strings(row.roles)
  if (!removed && (!Array.isArray(row.roles) || roles.length !== row.roles.length)) throw new ClientError('invalid')
  return {
    id, roles, setting: !!row.settingId || row.level === 'settings' || id.startsWith('change-setting-'),
    group: string(row.groupPermissionId) || undefined, removed,
  }
}
