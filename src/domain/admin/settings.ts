import type { WorkspaceImage } from './assets'
import type { Verification } from '../profile'

export type Value = string | number | boolean | (string | number)[]
export type SettingAction = 'smtpTest' | 'pushTest' | 'clearPreviews' | 'resetIrc'
export type ActionOutcome = { action: SettingAction; devices?: number; closed?: boolean }

const actionPermissions: Record<SettingAction, string> = {
  smtpTest: 'edit-privileged-setting',
  pushTest: 'test-push-notifications',
  clearPreviews: 'clear-oembed-cache',
  resetIrc: 'edit-privileged-setting',
}

export function canRunAction(item: Setting, allowed: (permission: string) => boolean) {
  return !!item.action && !item.blocked && canReadSetting(item.id, allowed) && allowed(actionPermissions[item.action])
}

export interface Setting {
  id: string
  group: string
  section: string
  kind: string
  label: string
  blocked: boolean
  confidential: boolean
  roomPick?: boolean
  action?: SettingAction
  asset?: WorkspaceImage
  alert?: string
  minimum?: number
  maximum?: number
  value?: Value
  original?: Value
  options: { value: string | number; label: string }[]
  multiline: boolean
  json: boolean
}
export type Counter = { id: string; value: number | boolean }
export interface SettingsApi {
  read(): Promise<Setting[]>
  image(item: Setting, file?: File): Promise<void>
  execute(item: Setting, proof?: Verification): Promise<ActionOutcome>
  save(item: Setting, next: Value, proof?: Verification): Promise<void>
  refreshLogin(proof?: Verification): Promise<void>
  analytics(): Promise<Counter[]>
}

export function validSettingNumber(item: Setting, value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) &&
    (item.minimum === undefined || value >= item.minimum) && (item.maximum === undefined || value <= item.maximum) &&
    (item.kind !== 'timespan' || value >= 0)
}

export const settingsPermissions = ['edit-privileged-setting', 'view-privileged-setting', 'manage-selected-settings'] as const

export function canReadSetting(id: string, allowed: (permission: string) => boolean) {
  return allowed('view-privileged-setting') || allowed('edit-privileged-setting') ||
    allowed('manage-selected-settings') && allowed('change-setting-' + id)
}

export const timeFactors = { days: 86400000, hours: 3600000, minutes: 60000, milliseconds: 1 }
type TimeUnit = keyof typeof timeFactors
export const timeUnits = Object.keys(timeFactors) as TimeUnit[]

export function durationUnit(value: number) {
  return timeUnits.find(unit => value % timeFactors[unit] === 0) ?? 'milliseconds'
}

export function durationValue(text: string, unit: TimeUnit) {
  if (!/^\d+$/.test(text.trim())) return
  const result = Number(text) * timeFactors[unit]
  if (Number.isSafeInteger(result)) return result
}
