import { validSettingNumber, type ActionOutcome, type Counter, type SettingAction, type Setting, type SettingsApi, type Value } from '../../domain/admin/settings'
import { imageName, sameImage } from '../../domain/admin/assets'
import { decodeImage } from './assets'
import { availableSetting } from '../../domain/admin/roles'
import { ClientError } from '../../domain/errors'
import type { Verification } from '../../domain/profile'
import { array, object, rows, string, type Json } from '../json'
import type { RocketStream } from '../realtime'
import { proof } from '../security'
import type { Transport } from '../transport'

const looksPrivate = /pass(?:word|phrase|wd)|token|secret|(?:api|signing|private|access|client|consumer|license|encryption|server)[_-]?key|(?:^|_)key(?:$|_)|credentials?|certificate|webhook|salt|signature|smtp[_-]?url/i

function primitive(input: unknown): input is number | string {
  return typeof input === 'string' || typeof input === 'number' && Number.isFinite(input)
}

function clean(input: unknown): Value | undefined {
  if (primitive(input) || typeof input === 'boolean') return input
  if (Array.isArray(input) && input.every(primitive)) return input.slice()
}

function roomNames(input: unknown) {
  const names = new Map<string, string>()
  if (input === '') return names
  if (!Array.isArray(input)) return
  for (const entry of input) {
    const room = object(entry)
    const id = string(room._id)
    if (!id || names.has(id)) return
    names.set(id, string(room.name) || id)
  }
  return names
}

function roomSelection(item: Setting, input: Value) {
  if (!Array.isArray(input) || new Set(input).size !== input.length) throw new ClientError('invalid')
  const known = new Set(item.options.map(option => option.value))
  return input.map(id => {
    if (typeof id !== 'string' || !id || !known.has(id)) throw new ClientError('invalid')
    return { _id: id }
  })
}

function matches(actual: unknown, expected: unknown) {
  if (typeof expected !== 'object' || expected === null) return actual === expected
  const ops = Object.entries(object(expected))
  return ops.length > 0 && ops.every(([key, value]) => {
    if (key === '$ne') return actual !== value
    if (key === '$eq') return actual === value
    if (key === '$in' || key === '$nin') return Array.isArray(value) && value.includes(actual) === (key === '$in')
    if (key === '$exists') return (actual !== undefined) === value
    if (typeof actual !== 'number' || typeof value !== 'number') return false
    return key === '$gt' ? actual > value : key === '$gte' ? actual >= value :
      key === '$lt' ? actual < value : key === '$lte' && actual <= value
  })
}

function available(condition: unknown, values: Map<string, unknown>, depth = 0): boolean {
  if (!condition) return true
  if (depth > 8) return false
  let data: unknown = condition
  if (typeof data === 'string') {
    try { data = JSON.parse(data) } catch { return false }
  }
  if (Array.isArray(data)) return data.every(part => available(part, values, depth + 1))
  const row = object(data)
  if (Array.isArray(row.$or)) return row.$or.some(part => available(part, values, depth + 1))
  if (Array.isArray(row.$and)) return row.$and.every(part => available(part, values, depth + 1))
  const id = string(row._id)
  return !!id && values.has(id) && matches(values.get(id), row.value)
}

function alertText(input: unknown) {
  const text = string(input).slice(0, 2048).replace(/<[^<>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  return text || undefined
}

function caption(id: string) { return id.replaceAll('_', ' ').trim() }

const commands = {
  smtpTest: { id: 'SMTP_Test_Button', method: 'sendSMTPTestEmail', results: ['Sending_your_mail_to_s'] },
  resetIrc: { id: 'IRC_Reset_Connection', method: 'resetIrcConnection', results: ['Connection_Reset', 'Connection_Closed'] },
  clearPreviews: { id: 'API_Embed_clear_cache_now', method: 'OEmbedCacheCleanup', results: ['cache_cleared'] },
} as const

export type SettingsMethod = 'private-settings/get' | (typeof commands)[keyof typeof commands]['method']

// A remote setting is descriptive. Only known identifier and action pairs may issue a request.
function knownAction(id: string, value: unknown): SettingAction | undefined {
  if (id === 'Push_test_push') {
    const route = object(value)
    return route.method === 'POST' && route.path === '/v1/push.test' ? 'pushTest' : undefined
  }
  for (const action of Object.keys(commands) as (keyof typeof commands)[]) {
    const command = commands[action]
    if (command.id === id && command.method === value) return action
  }
}

const excludedGroups = new Set(['ABAC', 'AI_Center', 'Device_Management', 'Enterprise', 'Federation', 'LDAP', 'OTR',
  'Outlook_Calendar', 'SAML', 'Video_Conference', 'WebRTC', 'VoIP', 'VoIP_TeamCollab'])
const editable = new Set(['boolean', 'int', 'range', 'select', 'multiSelect', 'multiLookup', 'string', 'language', 'font',
  'roomPick', 'code', 'relativeUrl', 'timezone', 'color', 'password', 'lookup', 'timespan', 'date'])

export function settings(input: unknown): Setting[] {
  const list = rows(input)
  const values = new Map(list.map(item => [string(item._id), item.value]))
  const groups = new Map(list.filter(item => item.type === 'group').map(item => [string(item._id), item]))
  const result: Setting[] = []
  for (const row of list) {
    const id = string(row._id)
    const group = string(row.group)
    const section = string(row.section)
    const kind = string(row.type)
    const parent = groups.get(group)
    if (!id || !kind || kind === 'group' || row.hidden || parent?.hidden ||
      !available(row.displayQuery, values) || !available(parent?.displayQuery, values)) continue
    if (row.enterprise || array(row.modules).length || excludedGroups.has(group) ||
      !availableSetting(id) || section.startsWith('Custom OAuth:')) continue
    const confidential = kind === 'password' || row.secret === true || row.private === true ||
      !['boolean', 'int', 'range', 'select'].includes(kind) && looksPrivate.test(id)
    const asset = kind === 'asset' && !confidential ? decodeImage(row) : undefined
    const action = kind === 'action' ? knownAction(id, row.value) : undefined
    const roomPick = kind === 'roomPick'
    const assigned = roomPick && !confidential ? roomNames(row.value) : undefined
    const defaults = roomPick && !confidential ? roomNames(row.packageValue) : undefined
    const value = roomPick ? assigned && [...assigned.keys()] : confidential || kind === 'action' ? undefined : clean(row.value)
    const fallback = roomPick ? defaults && [...defaults.keys()] : confidential ? undefined : clean(row.packageValue)
    const options = roomPick ? [...new Map([...(defaults ?? []), ...(assigned ?? [])])].map(([value, label]) => ({ value, label }))
      : array(row.values).map(object).flatMap(option =>
      primitive(option.key) ? [{ value: option.key, label: caption(string(option.i18nLabel) || String(option.key)) }] : [])
    const unsupported = kind === 'action' ? !action : kind === 'asset' ? !asset : !editable.has(kind) || ((!confidential || roomPick) && value === undefined) ||
      kind === 'select' && !options.length || id.startsWith('Custom_Script_')
    const blocked = unsupported || !!parent?.blocked || row.blocked === true || row.readonly === true || row.readOnly === true ||
      !available(row.enableQuery, values)
    result.push({
      id, group, section, label: caption(string(row.i18nLabel) || id), kind, blocked, confidential,
      roomPick, action, asset, alert: alertText(row.alert),
      minimum: typeof row.minValue === 'number' && Number.isSafeInteger(row.minValue) ? row.minValue : undefined,
      maximum: typeof row.maxValue === 'number' && Number.isSafeInteger(row.maxValue) ? row.maxValue : undefined,
      value, original: fallback, options, multiline: kind === 'code' || row.multiline === true,
      json: kind === 'code' && row.code === 'application/json',
    })
  }
  return result.sort((a, b) => a.group.localeCompare(b.group) || a.section.localeCompare(b.section) || a.id.localeCompare(b.id))
}

export class Settings implements SettingsApi {
  constructor(private readonly api: Transport, private readonly stream: () => RocketStream | undefined) {}

  async read() {
    const stream = this.stream()
    if (!stream) throw new ClientError('offline')
    return settings(await stream.settingsRequest('private-settings/get'))
  }

  async execute(item: Setting, verification?: Verification): Promise<ActionOutcome> {
    const { action, id } = item
    if (item.blocked || item.kind !== 'action' || !action) throw new ClientError('denied')
    if (action === 'pushTest') {
      if (id !== 'Push_test_push') throw new ClientError('denied')
      const data = await this.api.post('push.test', {}, await proof(verification))
      const devices = data.tokensCount
      if (typeof devices !== 'number' || !Number.isSafeInteger(devices) || devices < 0) throw new ClientError('invalid')
      return { action, devices }
    }
    const command = commands[action]
    if (!command || command.id !== id) throw new ClientError('denied')
    const stream = this.stream()
    if (!stream) throw new ClientError('offline')
    const data = object(await stream.settingsRequest(command.method))
    if (!command.results.some(message => message === data.message)) throw new ClientError('invalid')
    return { action, closed: data.message === 'Connection_Closed' }
  }

  async image(item: Setting, file?: File) {
    const asset = item.asset
    if (item.blocked || item.kind !== 'asset' || !asset || !imageName(asset.name) || item.id !== 'Assets_' + asset.name ||
      !file && !asset.url) throw new ClientError('denied')
    const latest = (await this.read()).find(setting => setting.id === item.id)
    if (!latest || latest.blocked || !latest.asset) throw new ClientError('denied')
    if (!sameImage(asset, latest.asset)) throw new ClientError('conflict')
    if (file) await this.api.uploadAsset(asset.name, file)
    else await this.api.post('assets.unsetAsset', { assetName: asset.name })
  }

  async save(item: Setting, next: Value, verification?: Verification) {
    if (item.kind === 'action' || item.kind === 'asset' || item.blocked || !item.id || !availableSetting(item.id)) throw new ClientError('denied')
    if (['timespan', 'range', 'int'].includes(item.kind) && !validSettingNumber(item, next)) throw new ClientError('invalid')
    if (item.json && typeof next === 'string' && next.trim()) {
      try { JSON.parse(next) } catch { throw new ClientError('invalid', 'admin.invalidJson') }
    }
    const value = item.kind === 'roomPick' ? roomSelection(item, next) : next
    await this.api.post('settings', { settings: [{ _id: item.id, value }] }, await proof(verification))
  }

  async refreshLogin(verification?: Verification) {
    await this.api.post('settings.refreshOAuthServices', {}, await proof(verification))
  }

  async analytics() {
    const data = await this.api.get('statistics')
    const result: Counter[] = []
    function visit(record: Json, prefix = '', depth = 0) {
      if (depth > 3) return
      for (const [key, value] of Object.entries(record)) {
        if (!/^[a-zA-Z][a-zA-Z0-9_]{0,80}$/.test(key) || looksPrivate.test(key) || key === 'success') continue
        const id = prefix + key
        if (typeof value === 'number' || typeof value === 'boolean') result.push({ id, value })
        else if (['push', 'os', 'process', 'apps', 'deploy', 'services', 'videoConf'].includes(key)) visit(object(value), id + '.', depth + 1)
      }
    }
    visit(data)
    return result.sort((a, b) => a.id.localeCompare(b.id))
  }
}
