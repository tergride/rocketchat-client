import { expect, test, vi } from 'vitest'
import { featureDefaults, changeFeature } from '../src/domain/admin/features'
import { newInbox, recipients } from '../src/domain/admin/connections'
import { ClientError } from '../src/domain/errors'
import { AdminConsole } from '../src/rocket/admin/console'
import { Connections } from '../src/rocket/admin/connections'
import { sections } from '../src/domain/admin/access'
import { durationUnit, durationValue, timeFactors } from '../src/domain/admin/settings'
import { settings, Settings } from '../src/rocket/admin/settings'
import { visiblePermission } from '../src/domain/admin/roles'
import { Moderation } from '../src/rocket/admin/moderation'
import { hookDetails } from '../src/rocket/admin/hooks'
import { Roles } from '../src/rocket/admin/roles'
import { Imports } from '../src/rocket/admin/imports'
import { Transport } from '../src/rocket/transport'

test('webhook diagnostics retain status and counts without exposing payloads, headers or URLs', () => {
  const view = JSON.parse(hookDetails({
    prepareSentMessage: [{ msg: 'private' }],
    httpCallData: { method: 'POST', headers: { authorization: 'private' }, url: 'https://example.test/private' },
    httpResult: JSON.stringify({ statusCode: 404, data: 'private', error: 'private' }),
    httpError: { code: 'ETIMEDOUT', message: 'private' }, error: 'private',
  }))
  expect(view).toMatchObject({
    prepareSentMessage: 1, httpCall: { method: 'POST' }, httpResult: { statusCode: 404 },
    httpError: { code: 'ETIMEDOUT' },
  })
  expect(JSON.stringify(view)).not.toContain('private')
})

test('workspace tools match granted global rights, personal and room-level access does not imply server access', () => {
  expect(sections(key => ['access-marketplace', 'edit-message', 'view-d-room', 'edit-room'].includes(key))).toEqual([])
  expect(sections(key => key === 'view-statistics')).toEqual(['overview', 'analytics'])
  expect(sections(key => key === 'view-logs')).toEqual([])
  expect(sections(key => key === 'manage-selected-settings')).toContain('settings')
  expect(visiblePermission('change-setting-LDAP_Enable')).toBe(false)
  expect(visiblePermission('change-setting-Message_Read_Receipt_Enabled')).toBe(false)
  expect(visiblePermission('manage-license')).toBe(false)
  expect(visiblePermission('manage-cloud')).toBe(true)
  expect(visiblePermission('add-oauth-service')).toBe(true)
  expect(visiblePermission('change-setting-Message_AllowStarring')).toBe(true)
})

test('removed features cannot be granted by submitting a stale role form', async () => {
  const api = new Transport('https://chat.example.test')
  const post = vi.spyOn(api, 'post').mockRejectedValue(new Error('unexpected network request'))
  const roles = new Roles(api)
  const role = { id: 'ops', name: 'ops', description: '', protected: false, mandatory2fa: false, room: false }
  for (const id of ['manage-apps', 'manage-license', 'manage-livechat-units', 'change-setting-LDAP_Enable']) {
    await expect(roles.permission(role, id, true)).rejects.toMatchObject({ reason: 'denied' })
  }
  expect(post).not.toHaveBeenCalled()
})

test('does not expose subscription management even with cloud permissions', () => {
  expect(sections(key => key === 'manage-cloud')).toEqual([])
})

test('timespans use safe whole milliseconds without shortening a custom interval', () => {
  for (const [value, expected] of [[86400000 * 30, 'days'], [3600000 * 25, 'hours'], [900000, 'minutes'], [60005, 'milliseconds'], [0, 'days']] as const) {
    const unit = durationUnit(value)
    expect(unit).toBe(expected)
    expect(durationValue(String(value / timeFactors[unit]), unit)).toBe(value)
  }
  for (const input of ['', '-1', '3.2', '1e3', '99999999999999']) expect(durationValue(input, 'days')).toBeUndefined()
})

test('room settings keep known channels and never rewrite unidentified entries', async () => {
  const api = new Transport('https://chat.example.test')
  const send = vi.spyOn(api, 'post').mockResolvedValue({})
  const service = new Settings(api, () => undefined)
  const decode = (value: unknown) => settings([{ _id: 'rooms', type: 'roomPick', value, packageValue: '' }])[0]!
  expect(decode('')).toMatchObject({ value: [], original: [], blocked: false })
  expect(decode([{ _id: 'first' }, {}]).blocked).toBe(true)
  const item = decode([{ _id: 'first', name: 'First' }])
  expect(item.value).toEqual(['first'])
  item.options.push({ value: 'extra', label: 'Extra' })
  for (const invalid of ['extra', ['first', 'first'], ['unlisted']]) {
    await expect(service.save(item, invalid)).rejects.toMatchObject({ reason: 'invalid' })
  }
  expect(send).not.toHaveBeenCalled()
  await service.save(item, ['first', 'extra'])
  expect(send).toHaveBeenCalledWith('settings', { settings: [{ _id: 'rooms', value: [{ _id: 'first' }, { _id: 'extra' }] }] }, undefined)
})

test('setting commands are matched by identifier and contract and cannot run as generic setting writes', async () => {
  const entry = (_id: string, value: unknown) => settings([{ _id, type: 'action', value }])[0]!
  const api = new Transport('https://chat.example.test')
  const send = vi.spyOn(api, 'post').mockResolvedValue({ tokensCount: 0 })
  const service = new Settings(api, () => undefined)
  const smtp = entry('SMTP_Test_Button', 'sendSMTPTestEmail')
  expect(smtp).toMatchObject({ action: 'smtpTest', blocked: false })
  for (const row of [entry('SMTP_Test_Button', 'resetIrcConnection'), entry('Unknown', 'sendSMTPTestEmail'),
    entry('Push_test_push', { method: 'POST', path: '/v1/other' }), entry('Push_test_push', { method: 'GET', path: '/v1/push.test' })]) {
    expect(row.blocked).toBe(true)
    await expect(service.execute(row)).rejects.toMatchObject({ reason: 'denied' })
  }
  await expect(service.save(smtp, 'other')).rejects.toMatchObject({ reason: 'denied' })
  await expect(service.execute(smtp)).rejects.toMatchObject({ reason: 'offline' })
  expect(send).not.toHaveBeenCalled()
  const push = entry('Push_test_push', { method: 'POST', path: '/v1/push.test' })
  expect(await service.execute(push)).toEqual({ action: 'pushTest', devices: 0 })
  expect(send).toHaveBeenCalledWith('push.test', {}, undefined)
  send.mockResolvedValueOnce({ tokensCount: -1 })
  await expect(service.execute(push)).rejects.toMatchObject({ reason: 'invalid' })
})

test('setting warnings are text only and number bounds are enforced before posting', async () => {
  const [field] = settings([{ _id: 'level', type: 'range', minValue: 0, maxValue: 5, value: 3,
    alert: '<b>Warning</b> <a href="https://example.test/">details</a>' }])
  expect(field?.alert).toBe('Warning details')
  const api = new Transport('https://chat.example.test')
  const send = vi.spyOn(api, 'post').mockResolvedValue({})
  const service = new Settings(api, () => undefined)
  for (const invalid of [-1, 6, '0', 2.5]) await expect(service.save(field!, invalid)).rejects.toMatchObject({ reason: 'invalid' })
  expect(send).not.toHaveBeenCalled()
  await service.save(field!, 0)
  expect(send).toHaveBeenCalledOnce()
})

test('conditional settings, protected values and FOSS exclusions are applied before rendering', () => {
  const fields = [
    { _id: 'enabled', type: 'boolean', value: true },
    { _id: 'color', type: 'string', value: 'blue', displayQuery: { _id: 'enabled', value: true }, enableQuery: { _id: 'enabled', value: { $ne: true } } },
    { _id: 'SMTP_Password', type: 'password', value: 'placeholder-a', packageValue: 'placeholder-b' },
    { _id: 'Access_Token', type: 'string', value: 'placeholder-c' },
    { _id: 'other', type: 'string', secret: true, value: 'placeholder-d' },
    { _id: 'missing', type: 'string', displayQuery: { _id: 'not-available', value: true } },
    { _id: 'LDAP_Enable', type: 'boolean', value: true },
    { _id: 'disabled', type: 'string', value: 'test', blocked: true },
    { _id: 'script', type: 'action', value: 'perform' },
  ]
  const output = settings(fields)
  expect(JSON.stringify(output)).not.toContain('placeholder')
  expect(output.map(row => row.id)).not.toContain('LDAP_Enable')
  expect(output.map(row => row.id)).not.toContain('missing')
  for (const id of ['color', 'disabled', 'script']) expect(output.find(row => row.id === id)?.blocked).toBe(true)
})

test('moderation cannot broaden a single complaint to every post when its message id is missing', async () => {
  const api = new Transport('https://chat.example.test')
  const moderation = new Moderation(api, 'self')
  const group = { userId: 'target', name: 'Test', username: 'test', count: 1, time: 0 }
  await expect(moderation.act(group, 'dismissPost', '')).rejects.toMatchObject({ reason: 'denied' })
  await expect(moderation.act({ ...group, userId: 'self' }, 'deactivate', '')).rejects.toMatchObject({ reason: 'denied' })
  const roles = new Roles(api)
  const role = { id: 'moderator', name: 'moderator', description: '', protected: true, mandatory2fa: false, room: true }
  await expect(roles.membership(role, '', 'test', true)).rejects.toMatchObject({ reason: 'invalid' })
  await expect(roles.delete(role)).rejects.toMatchObject({ reason: 'denied' })
})

test('presence controls need both server policy and every user management permission', () => {
  const full = (key: string) => ['edit-other-user-info', 'view-full-other-user-info'].includes(key)
  expect(sections(full)).not.toContain('presence')
  expect(sections(full, true)).toContain('presence')
  expect(sections(key => key === 'edit-other-user-info', true)).not.toContain('presence')
})

test('feature preview edits preserve unknown feature values and malformed settings', () => {
  const raw = '[{"name":"newFeature","value":true}]'
  const updated = changeFeature(raw, 'sidebarRail', true)
  expect(featureDefaults(updated)).toEqual(new Map([['newFeature', true], ['sidebarRail', true]]))
  expect(changeFeature('[{}]', 'sidebarRail', false)).toBe('[{}]')
})

test('inbox credentials stay local on lookup errors and only unsupported lookups fall back to submit', async () => {
  const api = new Transport('https://chat.example.test')
  const mail = new Connections(api)
  const item = { ...newInbox(), name: 'Support', email: ' support@example.test ' }
  for (const link of [item.imap, item.smtp]) Object.assign(link, { server: 'mail.example.test', password: 'sample' })
  const check = vi.spyOn(api, 'get')
    .mockRejectedValueOnce(new ClientError('denied'))
    .mockResolvedValueOnce({ emailInbox: {} })
    .mockRejectedValueOnce(new ClientError('unsupported'))
  const submit = vi.spyOn(api, 'post').mockResolvedValue({})
  await expect(mail.saveInbox(item)).rejects.toMatchObject({ reason: 'denied' })
  await expect(mail.saveInbox(item)).rejects.toBeInstanceOf(ClientError)
  expect(check).toHaveBeenCalledWith('email-inbox.search', { email: 'support@example.test' })
  expect(submit).not.toHaveBeenCalled()
  await mail.saveInbox(item)
  expect(submit).toHaveBeenCalledExactlyOnceWith('email-inbox', expect.objectContaining({ email: 'support@example.test' }))
})

test('invalid mail filters cannot degrade to a broadcast', () => {
  for (const raw of ['{', '{}', '[]', 'null', 'true', '0']) expect(() => recipients(raw)).toThrow()
  expect(recipients(' ')).toBe('')
  expect(recipients('{ "active": true }')).toBe('{"active":true}')
})

test('discard rereads the workspace import and refuses a replacement or a transfer that has started', async () => {
  const api = new Transport('https://chat.example.test')
  const imports = new Imports(api)
  const sent: string[] = []
  api.post = async endpoint => { sent.push(endpoint); return { success: true } }
  for (const [id, status] of [['another', 'importer_user_selection'], ['one', 'importer_importing_users'], ['one', 'importer_finishing']]) {
    api.get = async () => ({ operation: { _id: id, importerKey: 'csv', valid: true, status } })
    await expect(imports.discard('one')).rejects.toMatchObject({ reason: 'conflict' })
  }
  expect(sent).toEqual([])
})

test('workspace image metadata cannot redirect requests or replace newer artwork', async () => {
  const api = new Transport('https://chat.test')
  const post = vi.spyOn(api, 'post').mockResolvedValue({})
  const service = new Settings(api, () => undefined)
  const data = { _id: 'Assets_logo', _updatedAt: 4, type: 'asset', group: 'Assets', asset: 'logo',
    fileConstraints: { extensions: ['svg', 'png', 'html'] }, value: { url: 'assets/logo.svg', defaultUrl: 'images/logo/logo.svg' } }
  const decode = (changes = {}) => settings([{ ...data, ...changes }])[0]!
  const item = decode()
  expect(item.asset).toMatchObject({ name: 'logo', extensions: ['svg', 'png'], url: '/assets/logo.svg', original: '/images/logo/logo.svg' })
  for (const url of ['//site/assets/logo.svg', 'assets/logo.svg/abc', 'assets/background.png', 'assets/logo.svg?rc_token=x'])
    expect(decode({ value: { url } }).blocked).toBe(true)
  expect(decode({ asset: 'other' }).blocked).toBe(true)
  await expect(service.save(item, '')).rejects.toMatchObject({ reason: 'denied' })
  vi.spyOn(service, 'read').mockResolvedValueOnce([decode({ _updatedAt: 5 })]).mockResolvedValueOnce([item])
  await expect(service.image(item)).rejects.toMatchObject({ reason: 'conflict' })
  expect(post).not.toHaveBeenCalled()
  await service.image(item)
  expect(post).toHaveBeenCalledWith('assets.unsetAsset', { assetName: 'logo' })
})

test('welcome mail requires configured SMTP at submission, including a change after the form opened', async () => {
  const api = new Transport('https://example.test')
  const admin = new AdminConsole(api, 'self', () => {}, () => undefined)
  const get = vi.spyOn(api, 'get').mockResolvedValueOnce({ isSMTPConfigured: true })
    .mockResolvedValueOnce({ isSMTPConfigured: false }).mockResolvedValueOnce({ isSMTPConfigured: 'false' })
  const post = vi.spyOn(api, 'post').mockResolvedValue({})
  expect(await admin.smtpConfigured()).toBe(true)
  await expect(admin.saveUser('', { sendWelcomeEmail: true })).rejects.toMatchObject({ key: 'admin.mailOff' })
  await expect(admin.smtpConfigured()).rejects.toMatchObject({ reason: 'invalid' })
  expect(post).not.toHaveBeenCalled()
  await admin.saveUser('', { sendWelcomeEmail: false })
  expect(post).toHaveBeenCalledOnce()
  expect(get).toHaveBeenCalledTimes(3)
})

test('temporary passwords require a single confirmed address, current SMTP and an unchanged account', async () => {
  const api = new Transport('https://example.test')
  const admin = new AdminConsole(api, 'self', () => {}, () => undefined)
  const email = 'member@example.test'
  const temporaryPassword = { recipient: email, previousEmail: email }
  const get = vi.spyOn(api, 'get').mockResolvedValue({ isSMTPConfigured: false })
  const post = vi.spyOn(api, 'post').mockResolvedValue({})
  await expect(admin.saveUser('', { email, temporaryPassword, password: 'manual' })).rejects.toMatchObject({ reason: 'invalid' })
  await expect(admin.saveUser('', { email: 'different@example.test', temporaryPassword })).rejects.toMatchObject({ reason: 'invalid' })
  const list = email + ',extra@example.test'
  await expect(admin.saveUser('', { email: list, temporaryPassword: { recipient: list } })).rejects.toMatchObject({ reason: 'invalid' })
  expect(get).not.toHaveBeenCalled()
  await expect(admin.saveUser('', { email, temporaryPassword: { recipient: email } })).rejects.toMatchObject({ key: 'admin.mailOff' })
  get.mockResolvedValueOnce({ user: { _id: 'member', emails: [{ address: 'changed@example.test' }] } })
  await expect(admin.saveUser('member', { temporaryPassword })).rejects.toMatchObject({ key: 'admin.recipientChanged' })
  expect(post).not.toHaveBeenCalled()
  get.mockResolvedValue({ isSMTPConfigured: true })
  await admin.saveUser('', { email, temporaryPassword: { recipient: email } })
  expect(post.mock.calls[0]?.slice(0, 2)).toEqual(['users.create', { email, setRandomPassword: true, requirePasswordChange: true, password: '' }])
  get.mockResolvedValueOnce({ user: { _id: 'member', emails: [{ address: email }] } })
  await admin.saveUser('member', { temporaryPassword })
  expect(post.mock.calls[1]?.slice(0, 2)).toEqual(['users.update', {
    userId: 'member', data: { email, setRandomPassword: true, requirePasswordChange: true },
  }])
})

test('reset and account changes cannot target a federated identity', async () => {
  const api = new Transport('https://example.test')
  const admin = new AdminConsole(api, 'self', () => {}, () => undefined)
  vi.spyOn(api, 'get').mockResolvedValue({ user: { _id: 'remote', active: true, federated: true } })
  const post = vi.spyOn(api, 'post')
  const target = await admin.account('remote')
  await expect(admin.saveUser(target.id, { name: 'changed' })).rejects.toMatchObject({ reason: 'denied' })
  for (const action of ['deactivate', 'resetE2EKey', 'resetTOTP', 'logout', 'resetAvatar', 'welcome'] as const) {
    await expect(admin.act(target, action)).rejects.toMatchObject({ reason: 'denied' })
  }
  expect(post).not.toHaveBeenCalled()
})
