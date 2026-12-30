import { expect, test, vi } from 'vitest'
import { publicSettings } from '../src/rocket/public-settings'
import { AccountSecurity } from '../src/rocket/security'
import { decodeServer } from '../src/rocket/decode'
import { ClientError } from '../src/domain/errors'

test('required access steps follow the server order and check only available factors', async () => {
  const get = vi.fn(async () => ({ roles: [{ _id: 'member', mandatory2fa: true }] }))
  const api = new AccountSecurity({ get, post: vi.fn() }, 'u')
  const me = { _id: 'u', username: 'name', roles: ['member'] }
  const rules = { totp: true, email: false }
  await expect(api.required({ ...me, username: '', requirePasswordChange: true }, rules)).resolves.toBe('username')
  await expect(api.required({ ...me, requirePasswordChange: true }, rules)).resolves.toBe('password')
  await expect(api.required({ ...me, services: { totp: { enabled: true } } }, rules)).resolves.toBeUndefined()
  expect(get).not.toHaveBeenCalled()
  await expect(api.required({ ...me, services: { email2fa: { enabled: true } } }, rules)).resolves.toBe('factor')
  await expect(api.required({ ...me, roles: ['other'] }, rules)).resolves.toBeUndefined()
  await expect(api.required({ ...me, _id: 'other' }, rules)).rejects.toMatchObject({ reason: 'expired' })
  get.mockRejectedValueOnce(new ClientError('offline'))
  await expect(api.required(me, rules)).rejects.toMatchObject({ reason: 'offline' })
})

test('security flags are explicit and a factor must be enabled globally and by method', () => {
  const server = decodeServer('https://example.test', { version: '9.1' }, [
    { _id: 'Accounts_TwoFactorAuthentication_Enabled', value: true },
    { _id: 'Accounts_TwoFactorAuthentication_By_TOTP_Enabled', value: true },
    { _id: 'Accounts_Password_Policy_Enabled', value: true },
    { _id: 'Accounts_Password_Policy_MinLength', value: 10 },
  ])
  expect(server.accountRules).toMatchObject({ totp: true, email: false, password: { min: 10 } })
})

test('loads settings after a server page cap and rejects incomplete or looping reads', async () => {
  const keys = ['Site_Name', 'E2E_Enable', 'Message_MaxAllowedSize']
  const first = { settings: [{ _id: 'Site_Name', value: 'Demo' }], total: 3 }
  const get = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce({
    settings: [{ _id: 'E2E_Enable', value: true }, { _id: 'Message_MaxAllowedSize', value: 5000 }], total: 3,
  })
  const values = await publicSettings({ get }, keys)
  expect(values).toHaveLength(3)
  expect(get.mock.calls[1]?.[1]).toMatchObject({ offset: 1, count: 3 })
  expect(decodeServer('https://example.test', { version: '9.1' }, values)).toMatchObject({ maxMessage: 5000, encryption: { enabled: true } })
  get.mockResolvedValue(first)
  await expect(publicSettings({ get }, keys)).rejects.toMatchObject({ reason: 'invalid' })
})

test('personal token metadata is bounded, proofs are opt-in and archive URLs must be local download IDs', async () => {
  const get = vi.fn().mockResolvedValueOnce({ tokens: [{ name: 'local', lastTokenPart: 'prefix123456', token: 'discard' }] })
  const post = vi.fn().mockResolvedValue({ token: 'temporary' })
  const security = new AccountSecurity({ get, post }, 'u')
  expect(await security.tokens()).toEqual([{ name: 'local', suffix: '123456', bypass: false, created: 0 }])
  await security.changeToken('create', ' tool ')
  expect(post).toHaveBeenCalledWith('users.generatePersonalAccessToken', { tokenName: 'tool' }, undefined)
  for (const url of ['//example.test/data-export/item', '/data-export/../../file', '/file-upload/a', '/data-export/item?token=redacted']) {
    get.mockResolvedValueOnce({ url })
    await expect(security.archive(true)).rejects.toMatchObject({ reason: 'invalid' })
  }
  get.mockResolvedValueOnce({ url: '/data-export/item' })
  expect((await security.archive(false)).path).toBe('/data-export/item')
})
