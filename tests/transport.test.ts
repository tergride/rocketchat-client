import { describe, expect, it, vi } from 'vitest'
import { RocketClient } from '../src/rocket/client'
import { decodeServer } from '../src/rocket/decode'
import { Keychain } from '../src/rocket/encryption/session'
import { responseError } from '../src/rocket/errors'
import { Transport } from '../src/rocket/transport'
import { room } from './fixtures'

describe('Rocket.Chat response handling', () => {
  it('uses the server clock, prefers Retry-After and ignores invalid timer values', () => {
    const clock = Date.UTC(2021, 0, 1)
    const headers = { date: new Date(clock).toUTCString(), rateLimitReset: String(clock + 4100) }
    expect(responseError(429, '', false, headers)).toMatchObject({ reason: 'rate', retryMs: 4100 })
    expect(responseError(400, 'error-too-many-requests', false, {}, 3500).retryMs).toBe(3500)
    expect(responseError(429, '', false, { ...headers, retryAfter: '2' }).retryMs).toBe(2000)
    const date = new Date(clock + 8000).toUTCString()
    expect(responseError(429, '', false, { ...headers, retryAfter: date }).retryMs).toBe(8000)
    expect(responseError(429, '', false, { retryAfter: '0' }).retryMs).toBe(1000)
    expect(responseError(429, '', false, { ...headers, retryAfter: '9000000' }, -1).retryMs).toBe(4100)
    expect(responseError(429, '', false, { rateLimitReset: 'bad' }).retryMs).toBe(15000)
  })

  it('keeps file downloads on the connected workspace even for legacy or absolute upload locations', async () => {
    const keys = new Keychain({ get: vi.fn(), post: vi.fn() }, 'reader')
    const file = {
      _id: 'file', rid: 'here', name: 'План и фото.png', type: 'image/png',
      url: 'https://other.invalid/file-upload/file/old', path: '/ufs/store:Uploads/file/old',
    }
    const actual = await keys.readFile('here', file)
    expect(actual?.url).toBe('/file-upload/file/' + encodeURIComponent(file.name))
    const path = '/file-upload/file/uploaded-name'
    expect((await keys.readFile('here', { ...file, path }))?.url).toBe(path)
    expect(await keys.readFile('other', file)).toBeUndefined()
  })

  it.each(['8.0.0', '9.1.0'])('keeps temporary files out of listings without losing the raw offset on %s', async version => {
    const server = decodeServer('https://work.example.invalid', { version }, [])
    const get = vi.spyOn(Transport.prototype, 'get').mockResolvedValue({
      files: [{ _id: 'temp', name: 'pending', expiresAt: '2027-01-01' }, { _id: 'ready', name: 'shared' }], total: 3,
    })
    try {
      const client = new RocketClient(server, { userId: 'reader', token: 'test-data' })
      const listing = await client.files(room(), 0)
      expect(get.mock.calls[0]?.[1]?.onlyConfirmed).toBe(version === '9.1.0' ? true : undefined)
      expect(listing.files.map(file => file.id)).toEqual(['ready'])
      expect(listing).toMatchObject({ count: 2, more: true })
    } finally { get.mockRestore() }
  })

  it('does not request the 9.x thread jump on a server with the earlier REST contract', async () => {
    const server = decodeServer('https://work.example.invalid', { version: '8.0.0' }, [])
    const get = vi.spyOn(Transport.prototype, 'get').mockRejectedValue(new Error('unexpected network call'))
    try {
      const client = new RocketClient(server, { userId: 'reader', token: 'test-data' })
      expect(await client.threadContext('room', 'root', 'reply')).toBeUndefined()
      expect(get).not.toHaveBeenCalled()
    } finally { get.mockRestore() }
  })
})
