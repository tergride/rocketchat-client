import { decode64, encode64 } from '../domain/base64'
import { digest } from '../domain/digest'
import { records, type RecordChunk, type RecordFilter } from '../platform/records'
import { vault, type Sealed } from './secure'
import type { Metadata } from './limits'

export type Write = { meta: Metadata; body: Sealed | Blob }
type Part = { parts: number; header: string; data: string }
type Legacy = { registry?: string; rows: AsyncIterable<Write[]> }
const chunkSize = 144 * 1024
const registrySlot = () => digest('rcclient:v1:registry')

export class AndroidRecords {
  private pending: Promise<unknown> = Promise.resolve()
  private ready?: Promise<void>

  constructor(
    private readonly legacy: () => Promise<Legacy>,
    private readonly cleanup: () => Promise<void>,
    private readonly send = records,
  ) {}

  // Serialize reads too. A request between two file chunks must never observe a partial batch.
  private run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.pending.then(async () => {
      this.ready ??= this.initialize()
      await this.ready
      return task()
    })
    this.pending = next.catch(() => undefined)
    return next
  }

  private async initialize() {
    const version = await this.send<number>({ op: 'open' })
    if (version === 2) return
    if (version === 0) {
      const legacy = await this.legacy()
      if (legacy.registry !== undefined) await vault.write(await registrySlot(), legacy.registry)
      await this.transaction(legacy.rows, [], true)
    } else if (version !== 1) throw new Error('Unsupported storage version')
    // After commit, retry interrupted cleanup on the next launch without replaying old posts.
    try {
      await this.cleanup()
      await this.send({ op: 'cleaned' })
    } catch { /* The native copy is already authoritative. */ }
  }

  space() { return this.run(() => this.send<number>({ op: 'space' })) }
  registry() { return this.run(async () => (await vault.read(await registrySlot())) ?? undefined) }
  saveRegistry(value: string) { return this.run(async () => vault.write(await registrySlot(), value)) }

  list(filter: RecordFilter, limit?: number) {
    return this.run(async () => {
      const result: Metadata[] = []
      const query = { ...filter }
      while (true) {
        const size = Math.min(256, (limit ?? Infinity) - result.length)
        if (!size) break
        const batch = await this.send<Metadata[]>({ op: 'list', ...query, limit: size })
        result.push(...batch)
        const last = batch.at(-1)
        if (!last || batch.length < size) break
        if (query.history) query.before = { time: last.time, id: last.id }
        else query.after = last.id
      }
      return result
    })
  }

  read(ids: string[]) {
    return this.run(async () => {
      const result: (Write['body'] | undefined)[] = []
      while (result.length < ids.length) {
        const batch = await this.send<(Part | null)[]>({ op: 'read', ids: ids.slice(result.length, result.length + 160), part: 0 })
        if (!batch.length) throw new Error('Empty batch')
        for (const first of batch) {
          if (!first) { result.push(undefined); continue }
          const chunks = [decode64(first.data)]
          for (let part = 1; part < first.parts; ++part) {
            const [next] = await this.send<Part[]>({ op: 'read', ids: [ids[result.length]!], part })
            if (!next) throw new Error('Incomplete record')
            chunks.push(decode64(next.data))
          }
          if (first.header.startsWith('file:')) {
            result.push(new Blob(chunks, { type: first.header.slice(5) }))
          } else {
            const data = chunks.length === 1 ? chunks[0]!.buffer : await new Blob(chunks).arrayBuffer()
            result.push({ iv: decode64(first.header), data })
          }
        }
      }
      return result
    })
  }

  commit(put: Write[], remove: string[]) {
    return this.run(() => this.transaction([put], remove, false))
  }

  private async transaction(batches: AsyncIterable<Write[]> | Write[][], remove: string[], migrate: boolean) {
    const token = crypto.randomUUID()
    let started = false
    const begin = async () => {
      if (!started) await this.send({ op: 'begin', token })
      started = true
    }
    try {
      if (migrate || remove.length) await begin()
      let count = 0
      for (let i = 0; i < remove.length; i += 256) {
        await this.send({ op: 'write', token, rows: [], remove: remove.slice(i, i + 256) })
      }
      let rows: RecordChunk[] = []
      let size = 0
      const flush = async () => {
        if (!rows.length) return
        await begin()
        await this.send({ op: 'write', token, rows, remove: [] })
        rows = []
        size = 0
      }
      for await (const batch of batches) {
        for (const { meta, body } of batch) {
          count++
          const file = body instanceof Blob
          const length = file ? body.size : body.data.byteLength
          const parts = Math.max(1, Math.ceil(length / chunkSize))
          const header = file ? 'file:' + body.type : encode64(body.iv)
          for (let part = 0; part < parts; ++part) {
            const start = part * chunkSize
            const data = encode64(file ? await body.slice(start, start + chunkSize).arrayBuffer()
              : body.data.slice(start, start + chunkSize))
            const row = { id: meta.id, part, data }
            rows.push(part ? row : { ...row, meta, header, parts })
            size += data.length
            if (size >= 192 * 1024 || rows.length >= 100) await flush()
          }
        }
      }
      if (!started) {
        await this.send({ op: 'batch', token, rows, remove: [] })
        return
      }
      await flush()
      await this.send({ op: 'commit', token, migrate, count })
    } catch (error) {
      if (started) await this.send({ op: 'abort', token }).catch(() => undefined)
      throw error
    }
  }
}
