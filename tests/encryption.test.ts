import { describe, expect, it, vi } from 'vitest'
import { offlineSearch } from '../src/domain/history'
import { Outbox } from '../src/domain/outbox'
import type { Json } from '../src/rocket/decode'
import { encode64 } from '../src/domain/base64'
import { createIdentity, createSession, decryptContent, encryptContent, unwrapSession, wrapSession } from '../src/rocket/encryption/codec'
import { encryptFile, decryptFile } from '../src/rocket/encryption/files'
import { Keychain } from '../src/rocket/encryption/session'
import { ClientError } from '../src/rocket/errors'
import { decodeMessage } from '../src/rocket/decode'
import { message, post, room } from './fixtures'

function network(loseKeyResponse = false) {
  const identities = new Map<string, Json>()
  const wrapped = new Map<string, string>()
  const suggested = new Map<string, string>()
  const writes: Json[] = []
  let e2eKeyId = ''
  const service = (uid: string) => new Keychain({
    async get(endpoint) {
      if (endpoint === 'e2e.fetchMyKeys') return identities.get(uid) ?? {}
      if (endpoint === 'e2e.getUsersOfRoomWithoutKey') {
        return { users: Array.from(identities, ([_id, e2e]) => ({ _id, e2e })).filter(user => !wrapped.has(user._id)) }
      }
      throw Error('unexpected GET')
    },
    async post(endpoint, data = {}) {
      writes.push(data)
      switch (endpoint) {
        case 'e2e.setUserPublicAndPrivateKeys':
          if (identities.has(uid) && !data.force) throw Error('already configured')
          identities.set(uid, data)
          break
        case 'e2e.setRoomKeyID':
          if (e2eKeyId) throw Error('room key already reserved')
          e2eKeyId = String(data.keyID)
          if (loseKeyResponse) throw new ClientError('offline')
          break
        case 'e2e.updateGroupKey': wrapped.set(uid, String(data.key)); break
        case 'e2e.provideUsersSuggestedGroupKeys': {
          const keys = data.usersSuggestedGroupKeys as { general: { _id: string; key: string }[] }
          for (const entry of keys.general) suggested.set(entry._id, entry.key)
          break
        }
        case 'e2e.acceptSuggestedGroupKey': wrapped.set(uid, suggested.get(uid)!); suggested.delete(uid); break
        case 'e2e.requestSubscriptionKeys': break
        default: throw Error('unexpected POST')
      }
      return { success: true }
    },
  }, uid)
  return {
    service, writes, wrapped, suggested,
    async refresh(keys: Keychain, uid: string) {
      const current = room('general', { encrypted: true, type: 'p' })
      await keys.reconcile([current], [{ _id: 'general', e2eKeyId }],
        [{ rid: 'general', E2EKey: wrapped.get(uid), E2ESuggestedKey: suggested.get(uid) }])
      return current.keyState
    },
  }
}

describe('Rocket.Chat encryption interoperability', () => {
  it('recovers a room key after a lost response and respects later file removals', async () => {
    const server = network(true)
    const device = server.service('alice')
    await device.create(crypto.randomUUID())
    await server.refresh(device, 'alice')
    await expect(device.prepare('general', true)).rejects.toMatchObject({ reason: 'offline' })
    await server.refresh(device, 'alice')
    expect(await device.prepare('general', true)).toBe(true)
    const ciphertext = await device.seal('general', {
      files: [{ _id: 'first', name: 'first.png' }, { _id: 'second', name: 'second.png' }],
    })
    const original = { _id: 'm', rid: 'general', u: { _id: 'alice' }, ts: 100, t: 'e2e', content: ciphertext }
    const first = decodeMessage({ ...original, attachments: [{ type: 'removed-file', fileId: 'first' }] }, 'alice')
    const all = decodeMessage({ ...original, attachments: [{ type: 'removed-file' }] }, 'alice')
    expect((await device.read(first)).attachments.map(f => f.id)).toEqual(['second'])
    expect((await device.read(all)).attachments).toEqual([])
  })

  it('shares a group key, opens a second device, rotates the password and forgets keys on lock', async () => {
    const server = network()
    const first = server.service('alice')
    const second = server.service('bob')
    const otherDevice = server.service('bob')
    const a = crypto.randomUUID(), b = crypto.randomUUID(), next = crypto.randomUUID()
    await Promise.all([first.create(a), second.create(b)])
    expect(await server.refresh(first, 'alice')).toBe('waiting')
    expect(await first.prepare('general', true)).toBe(true)
    expect(await server.refresh(first, 'alice')).toBe('ready')
    expect(await first.share('general')).toBe(1)
    expect(await server.refresh(second, 'bob')).toBe('ready')
    expect(server.suggested.size).toBe(0)
    const text = 'Проверка — 🛰️'
    const ciphertext = await first.seal('general', { msg: text })
    expect(JSON.stringify([...server.writes, ciphertext])).not.toContain(text)
    expect([a, b].every(word => !JSON.stringify(server.writes).includes(word))).toBe(true)
    const m = message('id', { text: '', encrypted: true, ciphertext })
    const decoded = await second.read(m)
    expect(decoded).toMatchObject({ text, encrypted: true, unlocked: true })
    expect(offlineSearch([decoded], 'Проверка')).toEqual([])
    await second.change(b, next)
    await expect(otherDevice.unlock(b)).rejects.toMatchObject({ reason: 'denied' })
    await otherDevice.unlock(next)
    await server.refresh(otherDevice, 'bob')
    expect((await otherDevice.read(m)).text).toBe(text)
    otherDevice.lock()
    expect(await otherDevice.read(m)).toBe(m)
    await expect(otherDevice.seal('general', { msg: 'a' })).rejects.toMatchObject({ reason: 'denied' })
    server.wrapped.delete('bob')
    expect(await server.refresh(second, 'bob')).toBe('waiting')
    expect(await second.read(m)).toBe(m)
  })

  it('keeps old room keys read-only and refuses a proposed key with a different ID', async () => {
    const identity = await createIdentity()
    const key = await createSession()
    const wrapped = await wrapSession(key, identity.publicKey)
    await expect(unwrapSession(wrapped, identity.privateKey, 'unexpected')).rejects.toMatchObject({ reason: 'denied' })
    const restored = await unwrapSession(wrapped, identity.privateKey, key.kid)
    const sealed = await encryptContent(key, { msg: 'test' })
    expect(await decryptContent(new Map([[key.kid, restored]]), sealed)).toEqual({ msg: 'test' })
    await expect(decryptContent(new Map([[key.kid, restored]]), { ...sealed, iv: encode64(new Uint8Array(12)) })).rejects.toThrow()
    const kid = '123456789012'
    const legacy = await crypto.subtle.generateKey({ name: 'AES-CBC', length: 128 }, true, ['encrypt', 'decrypt'])
    const iv = crypto.getRandomValues(new Uint8Array(16))
    const bytes = await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, legacy, new TextEncoder().encode(JSON.stringify({ text: 'архив' })))
    const v1 = kid + encode64(new Uint8Array([...iv, ...new Uint8Array(bytes)]))
    const keys = new Map([[kid, { key: legacy, kid }]])
    expect(await decryptContent(keys, v1)).toEqual({ text: 'архив' })
  })

  it('encrypts the file and filename and rejects corrupted bytes before display', async () => {
    const raw = new Blob(['Файл участника'], { type: 'text/plain' })
    const upload = await encryptFile(raw, 'имя.txt')
    expect(upload.name).toMatch(/^[a-f0-9]{64}$/)
    expect(upload.file.type).toBe('application/octet-stream')
    const bytes = new Uint8Array(await upload.file.arrayBuffer())
    expect(await upload.file.text()).not.toBe(await raw.text())
    expect(await (await decryptFile(upload.file, raw.type, upload.metadata)).text()).toBe(await raw.text())
    bytes[0] = bytes[0]! ^ 1
    await expect(decryptFile(new Blob([bytes]), raw.type, upload.metadata)).rejects.toMatchObject({ reason: 'denied' })
  })

  it('holds a locked queue and never silently downgrades a protected post', async () => {
    const send = vi.fn(async () => message())
    const queue = [post('secured', { secure: true })]
    const current = room('general', { encrypted: true, keyState: 'locked' })
    const outbox = new Outbox({
      client: { send, upload: vi.fn(), changes: vi.fn(), get: vi.fn() }, queue, ready: () => true,
      room: () => current, userId: 'alice', changed() {}, confirmed() {}, failed() {},
    })
    outbox.pump()
    expect(queue[0]?.status).toBe('waiting')
    current.encrypted = false
    outbox.pump()
    await vi.waitFor(() => expect(queue[0]?.status).toBe('failed'))
    expect(send).not.toHaveBeenCalled()
  })
})
