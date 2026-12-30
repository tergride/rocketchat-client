import { object, string, strings, type Json } from './json'

type Transition = { added: string[]; removed: string[] }

// The first publication remains open. Incremental subscriptions normally end with nosub.
export class PresenceStream {
  private sent = new Set<string>()
  private desired = new Set<string>()
  private active = false
  private readonly changes = new Map<string, Transition>()
  private retry?: ReturnType<typeof setTimeout>
  private first?: { id: string; done: Promise<void>; finish(): void }

  constructor(private readonly subscribe: (change: Transition) => string) {}

  connect() {
    this.active = true
    this.sync()
  }

  update(ids: string[]) {
    this.desired = new Set(ids)
    this.sync()
  }

  ready() { return this.first?.done }

  private sync() {
    if (!this.active || this.retry) return
    const added = [...this.desired].filter(id => !this.sent.has(id))
    const removed = [...this.sent].filter(id => !this.desired.has(id))
    if (!added.length && !removed.length) return
    const id = this.subscribe({ added, removed })
    this.changes.set(id, { added, removed })
    this.sent = new Set(this.desired)
    if (!this.first) {
      // Seal the gap between the REST snapshot and the server installing its presence listeners.
      let finish!: () => void
      const done = new Promise<void>(resolve => {
        const fallback = setTimeout(resolve, 1800)
        finish = () => { clearTimeout(fallback); resolve() }
      })
      this.first = { id, done, finish }
    }
  }

  receive(frame: Json) {
    if (frame.msg === 'ready') {
      for (const id of strings(frame.subs)) {
        this.changes.delete(id)
        if (this.first?.id === id) this.first.finish()
      }
      return
    }
    const id = string(frame.id)
    const change = this.changes.get(id)
    this.changes.delete(id)
    if (this.first?.id === id) {
      this.first.finish()
      this.first = undefined
    }
    const error = object(frame.error)
    const delay = object(error.details).timeToReset
    if (!change || error.error !== 'too-many-requests' || typeof delay !== 'number' ||
      !Number.isFinite(delay) || delay < 0 || delay > 2147483547) return
    for (const uid of change.added) this.sent.delete(uid)
    for (const uid of change.removed) this.sent.add(uid)
    clearTimeout(this.retry)
    this.retry = setTimeout(() => {
      this.retry = undefined
      this.sync()
    }, Math.max(1000, Math.ceil(delay) + 100))
  }

  disconnect() {
    this.active = false
    this.first?.finish()
    this.first = undefined
    this.changes.clear()
    this.sent.clear()
    clearTimeout(this.retry)
    this.retry = undefined
  }
}
