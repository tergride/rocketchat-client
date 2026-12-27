import { describe, expect, it, vi } from 'vitest'
import { Outbox } from '../src/domain/outbox'
import type { Outgoing } from '../src/domain/model'
import { ClientError } from '../src/rocket/errors'
import { message, post, room } from './fixtures'

function setup(queue: Outgoing[], writable = true, maxFile = 0) {
  const send = vi.fn(async (item: Outgoing) => message(item.id, { rid: item.rid }))
  const get = vi.fn(async (id: string) => message(id))
  const changes = vi.fn(async () => ({ updated: [message('attachment', { attachments: [
    { id: 'upload', name: 'doc.pdf', url: '/file-upload/upload/', kind: 'document', type: 'application/pdf', size: 15 },
  ] })], deleted: [] }))
  const confirmed = vi.fn()
  const failed = vi.fn()
  const outbox = new Outbox({
    client: { send, get, upload: vi.fn(), changes, serverTime: () => 600000 }, queue, ready: () => true, userId: 'alice',
    limits: () => ({ maxFile, maxMessage: 0 }),
    room: id => room(id, { readOnly: !writable }), confirmed, failed, changed() {},
  })
  return { outbox, send, get, changes, confirmed, failed, queue }
}

describe('file policy in encrypted rooms', () => {
  const file = new File(['sample'], 'voice.ogg', { type: 'audio/ogg' })
  const input = { rid: 'private', thread: 'root', mirror: false, text: 'private caption', files: [file], maxFile: 0, limitMB: 40 }

  function offline(allowUnencrypted?: boolean) {
    const queue: Outgoing[] = []
    const disk = { enqueue: vi.fn(), posts: vi.fn(), savePost: vi.fn(), copy: vi.fn(), removePost: vi.fn() }
    const outbox = new Outbox({
      client: { send: vi.fn(), get: vi.fn(), upload: vi.fn(), changes: vi.fn() }, queue, disk,
      ready: () => false, userId: 'alice', room: id => room(id, { encrypted: true, keyState: 'ready' }),
      limits: () => ({ maxFile: 0, maxMessage: 0, encryption: {
        enabled: true, files: false, defaultPrivate: false, forcePrivate: false, allowUnencrypted,
      } }),
      confirmed() {}, failed() {}, changed() {},
    })
    return { outbox, queue, disk }
  }

  it('stores the protected caption separately and never adds text to the open file on edit', async () => {
    const { outbox, queue, disk } = offline(true)
    await outbox.enqueue(input)
    expect(disk.enqueue).toHaveBeenCalledOnce()
    expect(queue).toHaveLength(2)
    expect(queue[0]).toMatchObject({ text: input.text, secure: true, thread: 'root', mirror: false })
    expect(queue[0]?.file).toBeUndefined()
    expect(queue[1]).toMatchObject({ text: '', secure: true, file: { withoutE2EE: true }, thread: 'root', mirror: false })
    await outbox.edit(queue[1]!.id, 'new caption')
    expect(queue[1]?.text).toBe('')
    expect(disk.savePost).not.toHaveBeenCalled()
  })

  it.each([undefined, false])('rejects the entire submission when plaintext permission is %s', async allow => {
    const { outbox, queue, disk } = offline(allow)
    await expect(outbox.enqueue(input)).rejects.toMatchObject({ reason: 'denied' })
    expect(disk.enqueue).not.toHaveBeenCalled()
    expect(queue).toHaveLength(0)
  })
})

describe('delivery after losing a response', () => {
  it('removes a live echo immediately even when the HTTP response is still pending and fails', async () => {
    const { outbox, send, queue, confirmed, failed } = setup([post('first')])
    let reject!: (error: Error) => void
    send.mockImplementationOnce(() => new Promise((_, no) => { reject = no }))
    outbox.pump()
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce())
    await outbox.acknowledge(message('first', { rid: 'elsewhere' }))
    await outbox.acknowledge(message('first', { author: { id: 'bob', name: 'Боб', username: 'bob' } }))
    expect(queue).toHaveLength(1)
    const echo = message('first')
    const ack = outbox.acknowledge(echo)
    expect(queue).toHaveLength(0)
    expect(confirmed).toHaveBeenCalledWith(echo, true)
    reject(new ClientError('offline'))
    await ack
    await Promise.resolve()
    expect(confirmed).toHaveBeenCalledOnce()
    expect(failed).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledOnce()
  })

  it('uses the confirmed record without a second send', async () => {
    const { outbox, send, get, confirmed, queue } = setup([post('first', { verify: true })])
    outbox.pump()
    await vi.waitFor(() => expect(queue).toHaveLength(0))
    expect(get).toHaveBeenCalledWith('first')
    expect(send).not.toHaveBeenCalled()
    expect(confirmed).toHaveBeenCalledOnce()
    await outbox.acknowledge(message('first'))
    expect(confirmed).toHaveBeenCalledOnce()
  })

  it('only resends a missing ID and preserves order', async () => {
    const { outbox, send, get, queue } = setup([post('first', { verify: true }), post('second')])
    get.mockRejectedValueOnce(new ClientError('missing'))
    outbox.pump()
    await vi.waitFor(() => expect(queue).toHaveLength(0))
    expect(send.mock.calls.map(([item]) => item.id)).toEqual(['first', 'second'])
    expect(get.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[0]!)
  })

  it('holds one room on ambiguity while other rooms still deliver', async () => {
    const { outbox, send, get, queue } = setup([post('first', { verify: true }), post('next'), post('other', { rid: 'random' })])
    get.mockRejectedValueOnce(new ClientError('unsupported'))
    outbox.pump()
    await vi.waitFor(() => expect(queue).toHaveLength(2))
    expect(queue[0]?.status).toBe('uncertain')
    expect(send.mock.calls.map(([item]) => item.id)).toEqual(['other'])
    await outbox.cancel('first')
    await vi.waitFor(() => expect(queue).toHaveLength(0))
    expect(send.mock.calls.map(([item]) => item.id)).toEqual(['other', 'next'])
  })

  it('checks access before sending a retained message', async () => {
    const { outbox, send, queue } = setup([post()], false)
    outbox.pump()
    await vi.waitFor(() => expect(queue[0]?.status).toBe('failed'))
    expect(send).not.toHaveBeenCalled()
  })

  it('matches an acknowledged file by upload ID, never by name', async () => {
    const file = { name: 'doc.pdf', type: 'application/pdf', size: 15, uploadedId: 'upload' }
    const { outbox, send, queue, changes } = setup([post('file', { file, created: 9000000, submittedAt: 550000, verify: true })])
    outbox.pump()
    await vi.waitFor(() => expect(queue).toHaveLength(0))
    expect(changes).toHaveBeenCalledOnce()
    expect(changes).toHaveBeenCalledWith('general', 250000)
    expect(send).not.toHaveBeenCalled()
  })

  it('keeps a queued attachment when the server reduces its limit before reconnect', async () => {
    const file = { name: 'doc.pdf', type: 'application/pdf', size: 15 }
    const { outbox, send, queue } = setup([post('file', { file })], true, 10)
    outbox.pump()
    await vi.waitFor(() => expect(queue[0]?.status).toBe('failed'))
    expect(queue[0]?.file).toEqual(file)
    expect(queue[0]?.reason).toContain('лимит сервера')
    expect(send).not.toHaveBeenCalled()
  })
})
