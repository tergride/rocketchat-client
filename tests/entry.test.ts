import { expect, test, vi } from 'vitest'
import { entryAddress, invitation } from '../src/domain/entry'
import { manualCode } from '../src/domain/external'
import { signInProviders } from '../src/rocket/external'
import { casSession, resetSession } from '../src/rocket/auth-socket'
import { decodeServer } from '../src/rocket/decode'
import type { OpenSocket } from '../src/platform/socket'

test('entry links never make their token part of an API base or cross workspace boundaries', () => {
  const base = 'https://chat.example.test/team'
  expect(entryAddress(base + '/#/verify-email/a-b_c')).toEqual({ server: base, link: { type: 'verify-email', value: 'a-b_c' } })
  expect(entryAddress(base + '/#/enroll-account/a').link?.type).toBe('reset-password')
  expect(entryAddress(base + '/channel/%D0%BC%D0%B8%D1%80').link?.value).toBe('мир')
  expect(invitation(base, base + '/invite/a')).toBe('a')
  for (const other of ['https://chat.example.test', base + 's', 'https://example.test/team', 'https://chat.example.test:444/team']) {
    expect(invitation(base, other + '/invite/a')).toBeUndefined()
  }
  for (const path of ['/invite/foo/bar', '/invite/%2f', '/register/code?next=1', '/#/verify-email/%00', '/reset-password/a%20b']) {
    expect(() => entryAddress(base + path)).toThrow()
  }
  const policy = decodeServer(base, { version: '9.1.0' }, [])
  expect(policy.entry).toMatchObject({ reset: false, guest: false, registration: undefined })
})

test('reset submits once on the selected server, ignores unrelated results and closes immediately', async () => {
  const close = vi.fn()
  const send = vi.fn(async (_frame: string) => undefined)
  let frame!: (data: unknown) => void
  const open: OpenSocket = async (url, receive) => {
    expect(url).toBe('wss://chat.example.test/base/websocket')
    frame = data => receive(JSON.stringify(data))
    return { send, close }
  }
  const result = resetSession('https://chat.example.test/base', 'token', 'new', open)
  await Promise.resolve()
  frame({ msg: 'connected' })
  frame({ msg: 'connected' })
  expect(send).toHaveBeenCalledTimes(2)
  const { id } = JSON.parse(send.mock.calls[1]![0]) as { id: string }
  frame({ msg: 'result', id: 'mismatch', result: { id: 'wrong', token: 'wrong' } })
  expect(close).not.toHaveBeenCalled()
  frame({ msg: 'result', id, result: { id: 'me', token: 'fresh' } })
  await expect(result).resolves.toEqual({ userId: 'me', token: 'fresh' })
  expect(close).toHaveBeenCalledOnce()
  await expect(resetSession('https://chat.example.test', 'expired', 'test', async (_url, _receive, lost) => {
    lost()
    return { close, send }
  })).rejects.toMatchObject({ reason: 'offline' })
  expect(close).toHaveBeenCalledTimes(2)
})

test('a pasted code belongs to the selected workspace only and never takes a session token', () => {
  const site = 'https://chat.example.test/team'
  const code = 'a4'.repeat(32)
  const link = site + '/home?loginCode=' + code
  expect(manualCode(site, code)).toEqual({ kind: 'code', code })
  expect(manualCode(site, link + '&loginClient=desktop')).toEqual({ kind: 'code', code })
  for (const invalid of [code.slice(1), link + '&loginCode=' + code, link + '#x', link + '&resumeToken=a',
    link.replace('/team/', '/teams/'), link.replace('/team/', '/other/../team/'), link.replace('chat.', 'evil.'),
    link.replace('https://', 'https://test@'), 'rocketchat://auth?host=' + site + '&token=' + code]) {
    expect(() => manualCode(site, invalid)).toThrow()
  }
})

test('accepts a one-time login-token link only for the chosen server and installation path', () => {
  const base = 'https://chat.example.test/team'
  const token = 'one_time-8'
  const link = base + '/login-token/' + token
  expect(manualCode(base, link)).toEqual({ kind: 'login-token', token })
  for (const other of [token, link + '?extra', link + '#extra', link + '/more', link.replace('team/', 'team2/'),
    link.replace('/team/', '/outside/../team/'), link.replace('chat.', 'other.'), link.replace('https://', 'https://user@'),
    link.replace('one_', '%2F'), link.replace(token, 'a'.repeat(513))]) expect(() => manualCode(base, other)).toThrow()
})

test('lists only enabled services and binds the CAS return address to the chosen workspace', () => {
  const site = 'https://chat.example.test/team'
  const cas = (url: string) => ({ service: 'cas', login_url: url })
  for (const url of ['http://auth.example.test', 'http://127.0.0.1:8080', 'https://user@auth.example.test',
    'https://auth.example.test?service=other', 'https://tauri.localhost/', 'https://issuer.example.test/#fragment']) {
    expect(signInProviders(site, [cas(url)])).toEqual([])
  }
  expect(signInProviders(site, [
    { service: 'gitlab' }, { service: 'gitlab' }, { service: 'example', showButton: false },
    { service: 'ldap' }, { service: 'password' }, { service: 'custom', enabled: false }, { service: '../invalid' },
    cas('https://auth.example.test/sso?lang=ru'),
  ])).toEqual([
    { kind: 'cas', url: 'https://auth.example.test/sso?lang=ru', origin: 'https://auth.example.test' },
    { kind: 'oauth', service: 'gitlab' },
  ])
})

test('ignores legacy enterprise service descriptions and keeps local OAuth', () => {
  expect(signInProviders('https://chat.example.test/team', [
    { service: 'saml', clientConfig: { provider: 'office' } }, { service: 'LDAP' }, { service: 'one' },
  ])).toEqual([{ kind: 'oauth', service: 'one' }])
})

test('exchanges a CAS grant once, with the credentialToken nested inside cas', async () => {
  const close = vi.fn()
  const send = vi.fn(async (_frame: string) => undefined)
  let frame!: (data: unknown) => void
  const result = casSession('https://chat.example.test', 'one-use', async (_url, receive) => {
    frame = data => receive(JSON.stringify(data))
    return { send, close }
  })
  await Promise.resolve()
  frame({ msg: 'connected' })
  frame({ msg: 'connected' })
  expect(send).toHaveBeenCalledTimes(2)
  const request = JSON.parse(send.mock.calls[1]![0]) as { id: string }
  expect(request).toMatchObject({ method: 'login', params: [{ cas: { credentialToken: 'one-use' } }] })
  frame({ msg: 'result', id: request.id, result: { id: 'me', token: 'fresh' } })
  await expect(result).resolves.toEqual({ userId: 'me', token: 'fresh' })
  expect(close).toHaveBeenCalledOnce()
})
