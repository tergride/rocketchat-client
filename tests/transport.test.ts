import { describe, expect, it, vi } from 'vitest'
import { RocketClient } from '../src/rocket/client'
import { attachments, decodeServer } from '../src/rocket/decode'
import { Keychain } from '../src/rocket/encryption/session'
import { responseError } from '../src/rocket/errors'
import { Transport } from '../src/rocket/transport'
import { room } from './fixtures'

describe('Rocket.Chat response handling', () => {
  it('ignores a stale cloud counter with and without a build marker', () => {
    const settings = [{ _id: 'Cloud_Workspace_AirGapped_Restrictions_Remaining_Days', value: 0 }]
    const decode = (fossBuild?: unknown) => decodeServer('https://work.example.invalid', { version: '9.1', fossBuild }, settings)
    expect(decode().readOnly).toBe(false)
    expect(decode('  ').readOnly).toBe(false)
    expect(decode('9.1.0-custom').readOnly).toBe(false)
    expect(decode({ version: '9.1.0-custom' }).readOnly).toBe(false)
  })

  it('keeps originals and associates generated previews without merging same-name uploads', () => {
    const files = ['first', 'preview', 'second', 'other'].map(_id => ({ _id, name: 'same.gif', type: 'image/gif' }))
    const result = attachments({ files, attachments: [
      { fileId: 'first', title_link: '/file-upload/first/same.gif', image_url: '/file-upload/preview/same.gif',
        image_dimensions: { width: 900, height: 600 }, image_type: 'image/jpeg' },
      { fileId: 'second', title_link: '/file-upload/second/same.gif', image_url: '/file-upload/second/same.gif' },
    ] })
    expect(result.map(item => item.id)).toEqual(['first', 'second', 'other'])
    expect(result[0]).toMatchObject({ type: 'image/gif', dimensions: { width: 900, height: 600 },
      url: '/file-upload/first/same.gif', thumb: '/file-upload/preview/same.gif' })
    expect(result[1]?.thumb).toBeUndefined()
    expect(attachments({ files: [{ ...files[1], typeGroup: 'thumb' }, files[0]] }).map(file => file.id)).toEqual(['first'])
  })

  it('only accepts an empty sign-out after the workspace rejects that session', async () => {
    const mock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ status: 'success' }))
      .mockResolvedValueOnce(new Response(null))
      .mockResolvedValueOnce(Response.json({}, { status: 401 }))
      .mockResolvedValueOnce(new Response(null))
      .mockResolvedValueOnce(Response.json({ _id: 'same' }))
      .mockResolvedValueOnce(new Response(null))
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(new Response(null))
    try {
      const session = new Transport('http://127.0.0.1:3200', { userId: 'same', token: 'temporary' })
      await expect(session.post('logout')).resolves.toMatchObject({ status: 'success' })
      expect(mock).toHaveBeenCalledTimes(1)
      await expect(session.post('logout')).resolves.toMatchObject({ success: true })
      await expect(session.post('logout')).rejects.toMatchObject({ reason: 'invalid' })
      await expect(session.post('logout')).rejects.toMatchObject({ reason: 'offline' })
      await expect(session.post('chat.sendMessage')).rejects.toMatchObject({ reason: 'invalid' })
      expect(mock.mock.calls.filter(([url]) => String(url).endsWith('/me'))).toHaveLength(3)
    } finally { mock.mockRestore() }
  })

  it('shares in-flight GETs and observes remaining quota and 429 per route', async () => {
    const clock = Date.UTC(2026, 0, 1)
    vi.useFakeTimers()
    vi.setSystemTime(clock)
    const mock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ success: true }, { headers: {
        'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(clock + 4500),
      } }))
      .mockResolvedValueOnce(Response.json({ success: true }))
      .mockResolvedValueOnce(Response.json({}, { status: 429, headers: { 'Retry-After': '2' } }))
      .mockResolvedValueOnce(Response.json({ success: true }))
    try {
      const client = new Transport('http://127.0.0.1:3200')
      const history = (roomId: string) => client.get('channels.history', { roomId })
      await Promise.all([history('a'), history('a')])
      expect(mock).toHaveBeenCalledTimes(1)
      await expect(history('b')).rejects.toMatchObject({ reason: 'rate', retryMs: 4500 })
      await client.get('me')
      vi.setSystemTime(clock + 4500)
      await expect(history('b')).rejects.toMatchObject({ reason: 'rate', retryMs: 2000 })
      await expect(history('c')).rejects.toMatchObject({ reason: 'rate', retryMs: 2000 })
      expect(mock).toHaveBeenCalledTimes(3)
      vi.setSystemTime(clock + 6500)
      await expect(history('c')).resolves.toMatchObject({ success: true })
    } finally {
      mock.mockRestore()
      vi.useRealTimers()
    }
  })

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

  it('measures streamed bytes, stops on a size limit without trusting a header, and observes cancellation', async () => {
    const mock = vi.spyOn(globalThis, 'fetch')
    const client = new Transport('http://127.0.0.1:3200')
    const path = '/file-upload/id/photo.png'
    const progress = vi.fn()
    const signal = new AbortController().signal
    const response = () => new Response(new ReadableStream({
      start(stream) {
        stream.enqueue(new Uint8Array([0, 1]))
        stream.enqueue(new Uint8Array([2]))
        stream.close()
      },
    }), { headers: { 'content-type': 'image/png' } })
    try {
      mock.mockResolvedValueOnce(response()).mockResolvedValueOnce(response())
      const result = await client.asset(path, 3, { signal, progress })
      expect(progress.mock.calls).toEqual([[2], [3]])
      expect(result.type).toBe('image/png')
      expect(new Uint8Array(await result.arrayBuffer())).toEqual(Uint8Array.from([0, 1, 2]))
      await expect(client.asset(path, 2, { signal })).rejects.toMatchObject({ reason: 'large' })
      expect(mock.mock.calls[1]?.[1]?.signal?.aborted).toBe(true)
      const stop = new AbortController()
      mock.mockResolvedValueOnce(response())
      await expect(client.asset(path, 3, { signal: stop.signal, progress: () => stop.abort() })).rejects.toMatchObject({ reason: 'cancel' })
      expect(mock.mock.calls[2]?.[1]?.signal?.aborted).toBe(true)
      await expect(client.asset(path, 3, { signal: stop.signal })).rejects.toMatchObject({ reason: 'cancel' })
      expect(mock).toHaveBeenCalledTimes(3)
    } finally { mock.mockRestore() }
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
