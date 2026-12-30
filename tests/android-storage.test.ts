import { expect, test, vi } from 'vitest'
import type { RecordChunk, RecordRequest } from '../src/platform/records'
import { AndroidRecords, type Write } from '../src/storage/android'

function attachment(): Write {
  const blob = new Blob([new Uint8Array(310_001).map((_, i) => i % 251)], { type: 'application/octet-stream' })
  return {
    meta: { id: 'copy', kind: 'copy', account: 'a', time: 1, bytes: blob.size, group: '', viewed: 1 },
    body: blob,
  }
}

function transport(run: (op: RecordRequest) => unknown) {
  return async <T>(op: RecordRequest): Promise<T> => run(op) as T
}

test('migration retries cleanup after a crash without restoring deleted messages or replaying the queue', async () => {
  let version = 0
  const calls: string[] = []
  const legacy = vi.fn(async () => ({ rows: (async function* () { yield [attachment()] })() }))
  const cleanup = vi.fn().mockRejectedValueOnce(new Error('WebView closed')).mockResolvedValue(undefined)
  const open = () => new AndroidRecords(legacy, cleanup, transport(op => {
    calls.push(op.op)
    if (op.op === 'open') return version
    if (op.op === 'commit') {
      expect(op).toMatchObject({ migrate: true, count: 1 })
      version = 1
    }
    if (op.op === 'cleaned') version = 2
    if (op.op === 'list') return []
  }))
  await open().list({})
  expect(version).toBe(1)
  await open().list({})
  await open().list({})
  expect(version).toBe(2)
  expect(cleanup).toHaveBeenCalledTimes(2)
  expect(legacy).toHaveBeenCalledTimes(1)
  expect(calls.filter(op => op === 'commit')).toHaveLength(1)
})

test('interrupted migration keeps the source and rejects writes instead of opening a new empty profile', async () => {
  const calls: string[] = []
  const cleanup = vi.fn()
  const db = new AndroidRecords(async () => ({
    rows: (async function* () {
      yield [attachment()]
      throw new Error('incomplete source')
    })(),
  }), cleanup, transport(op => {
    calls.push(op.op)
    if (op.op === 'open') return 0
  }))
  await expect(db.list({})).rejects.toThrow('incomplete source')
  await expect(db.commit([], ['draft'])).rejects.toThrow('incomplete source')
  expect(calls).toContain('write')
  expect(calls.at(-1)).toBe('abort')
  expect(calls).not.toContain('commit')
  expect(cleanup).not.toHaveBeenCalled()
})

test('queued file and draft removal share one transaction, readers never see a partially written copy', async () => {
  const chunks: RecordChunk[] = []
  const calls: string[] = []
  const db = new AndroidRecords(vi.fn(), vi.fn(), transport(op => {
    calls.push(op.op)
    if (op.op === 'open') return 2
    if (op.op === 'write') {
      if (!op.rows.length) expect(op.remove).toEqual(['draft'])
      chunks.push(...op.rows)
    }
    if (op.op === 'read') return [chunks[op.part]]
  }))
  const source = attachment()
  const [, [copy]] = await Promise.all([db.commit([source], ['draft']), db.read(['copy'])])
  expect(calls.indexOf('commit')).toBeLessThan(calls.indexOf('read'))
  expect(chunks).toHaveLength(3)
  expect(copy).toBeInstanceOf(Blob)
  if (!(copy instanceof Blob) || !(source.body instanceof Blob)) throw new Error('Missing copy')
  expect(copy.type).toBe(source.body.type)
  expect(await copy.arrayBuffer()).toEqual(await source.body.arrayBuffer())
  chunks.pop()
  await expect(db.read(['copy'])).rejects.toThrow('Incomplete record')
})

test('pagination advances by timestamp and id across ties and stops at the requested limit', async () => {
  const db = new AndroidRecords(vi.fn(), vi.fn(), transport(op => {
    if (op.op === 'open') return 2
    if (op.op !== 'list') throw new Error('Unexpected request')
    if (op.before) {
      expect(op.before).toEqual({ time: 8, id: '2' })
      expect(op.limit).toBe(1)
      return [{ time: 8, id: '1' }]
    }
    return Array.from({ length: 256 }, (_, i) => ({ time: 8, id: String(257 - i) }))
  }))
  const rows = await db.list({ group: 'room', history: true }, 257)
  expect(rows).toHaveLength(257)
  expect(rows.at(-1)?.id).toBe('1')
})
