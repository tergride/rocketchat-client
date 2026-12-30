import { draftKey } from '../../domain/history'
import type { Activity, ParticipantActivity, Stream, StreamEvent } from '../../domain/model'

type OutgoingActivity = Exclude<Activity, 'playing'>
interface Local {
  rid: string
  thread?: string
  name: string
  actions: Set<OutgoingActivity>
  uploads: number
  renew?: ReturnType<typeof setTimeout>
  idle?: ReturnType<typeof setTimeout>
}

const refresh = 5000
const expiry = 15000

export class RoomActivity {
  private readonly local = new Map<string, Local>()
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()

  constructor(
    private readonly visible: Map<string, ParticipantActivity[]>,
    private readonly current: () => string,
    private readonly name: () => string,
    private readonly allowed: () => boolean,
    private readonly stream: () => Pick<Stream, 'roomActivity'> | undefined,
  ) {}

  receive({ rid, thread, name, activity }: Extract<StreamEvent, { kind: 'room-activity' }>) {
    if (rid !== this.current() || name === this.name()) return
    const key = draftKey(rid, thread)
    const id = JSON.stringify([key, name])
    const timer = this.timers.get(id)
    if (!timer && (!activity || this.timers.size >= 256)) return
    clearTimeout(timer)
    const others = this.visible.get(key) ?? []
    const remove = () => {
      this.timers.delete(id)
      const next = this.visible.get(key)?.filter(user => user.name !== name)
      if (next?.length) this.visible.set(key, next)
      else this.visible.delete(key)
    }
    if (!activity) return remove()
    const previous = others.find(user => user.name === name)
    if (previous?.activity !== activity) {
      this.visible.set(key, [...others.filter(user => user !== previous), { name, activity }])
    }
    this.timers.set(id, setTimeout(remove, expiry))
  }

  private send(entry: Local) {
    clearTimeout(entry.renew)
    const key = draftKey(entry.rid, entry.thread)
    if (!this.allowed() || entry.rid !== this.current() || entry.name !== this.name()) entry.actions.clear()
    this.stream()?.roomActivity(entry.rid, entry.name, [...entry.actions], entry.thread)
    if (entry.actions.size) entry.renew = setTimeout(() => this.send(entry), refresh)
    else {
      clearTimeout(entry.idle)
      this.local.delete(key)
    }
  }

  private begin(rid: string, thread?: string) {
    if (!rid || rid !== this.current() || !this.allowed() || !this.name()) return
    const key = draftKey(rid, thread)
    let entry = this.local.get(key)
    if (!entry) {
      entry = { rid, thread, name: this.name(), actions: new Set(), uploads: 0 }
      this.local.set(key, entry)
    }
    return entry
  }

  typing(rid: string, active: boolean, thread?: string) {
    const entry = active ? this.begin(rid, thread) : this.local.get(draftKey(rid, thread))
    if (!entry) return
    clearTimeout(entry.idle)
    if (active) {
      entry.idle = setTimeout(() => this.typing(rid, false, thread), refresh)
      if (entry.actions.has('typing')) return
      entry.actions.add('typing')
    } else if (!entry.actions.delete('typing')) return
    this.send(entry)
  }

  start(rid: string, activity: 'recording' | 'uploading', thread?: string) {
    const entry = this.begin(rid, thread)
    if (!entry) return
    if (activity === 'uploading') entry.uploads++
    if (!entry.actions.has(activity)) {
      entry.actions.add(activity)
      this.send(entry)
    }
    let finished = false
    return () => {
      if (finished || this.local.get(draftKey(rid, thread)) !== entry) return
      finished = true
      if (activity === 'uploading' && --entry.uploads > 0) return
      if (entry.actions.delete(activity)) this.send(entry)
    }
  }

  silence() {
    for (const entry of this.local.values()) {
      entry.actions.clear()
      this.send(entry)
    }
  }

  clear() {
    this.silence()
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
    this.visible.clear()
  }
}
