import { shallowReactive } from 'vue'
import { problem } from '../../domain/errors'
import type { Client, Message } from '../../domain/model'

type Lookup = Pick<Client, 'quoteSources'>

export class QuotePreviews {
  private readonly cache = shallowReactive(new Map<string, Message | null>())
  private readonly queued = new Set<string>()
  private timer?: ReturnType<typeof setTimeout>
  private generation = 0
  private rid = ''
  private nextBatch = 0

  constructor(private readonly client: Lookup, private readonly active: () => string) {}

  get(rid: string, id: string) {
    return this.rid === rid ? this.cache.get(id) : undefined
  }

  request(rid: string, id: string) {
    if (!this.client.quoteSources || this.active() !== rid) return
    if (this.rid !== rid) {
      this.clear()
      this.rid = rid
    }
    if (this.cache.has(id) || this.queued.has(id) || this.queued.size >= 100) return
    this.queued.add(id)
    this.timer ??= setTimeout(() => { void this.flush() }, Math.max(300, this.nextBatch - Date.now()))
  }

  private async flush() {
    this.timer = undefined
    const { rid, generation } = this
    const ids = [...this.queued]
    this.queued.clear()
    if (!ids.length || this.active() !== rid || !this.client.quoteSources) return
    // A long timeline can mount hundreds of quotes. One read per batch, no individual network fallback.
    this.nextBatch = Date.now() + 7500
    for (const id of ids) this.cache.set(id, null)
    try {
      const sources = await this.client.quoteSources(rid, ids)
      if (this.generation !== generation || this.active() !== rid) return
      for (const source of sources) {
        if (source.rid === rid && ids.includes(source.id) && this.cache.has(source.id)) this.cache.set(source.id, source)
      }
    } catch (e) {
      const error = problem(e)
      if (error.reason === 'rate') this.nextBatch = Math.max(this.nextBatch, Date.now() + (error.retryMs ?? 60000))
    } finally {
      if (this.generation === generation) {
        while (this.cache.size > 300) this.cache.delete(this.cache.keys().next().value!)
      }
    }
  }

  forget(rid: string, ids: string[]) {
    if (this.rid !== rid) return
    for (const id of ids) {
      this.queued.delete(id)
      this.cache.delete(id)
    }
  }

  clear(rid?: string) {
    if (rid && this.rid !== rid) return
    this.generation++
    clearTimeout(this.timer)
    this.timer = undefined
    this.rid = ''
    this.queued.clear()
    this.cache.clear()
  }
}
