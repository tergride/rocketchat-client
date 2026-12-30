import { shallowRef } from 'vue'
import type { Announcement } from '../../domain/announcements'
import { android } from '../../platform/device'
import type { Workspace } from './workspace'

export class AnnouncementInbox {
  private readonly items = shallowRef<Announcement[]>([])
  private remote: Announcement[] = []
  private revision = 0
  private next = 0
  private throttle = 0
  private timer?: ReturnType<typeof setTimeout>
  private expiry?: ReturnType<typeof setTimeout>

  constructor(private readonly ws: Workspace) {}

  get entries() { return this.items.value }

  sync() {
    clearTimeout(this.expiry)
    const now = Date.now()
    const all = [...(this.ws.client.announcements?.personal ?? []), ...this.remote]
    const pending = all.filter(item => !item.expires || now < item.expires)
    this.items.value = [...new Map(pending.map(item => [item.id, item])).values()].sort((a, b) => b.priority - a.priority)
    const earliest = Math.min(...pending.map(item => item.expires ?? Infinity))
    if (Number.isFinite(earliest)) this.expiry = setTimeout(() => this.sync(), Math.min(earliest - now, 86400000))
  }

  async load() {
    const api = this.ws.client.announcements
    if (!api || !this.ws.online || this.ws.closedSession || Date.now() < this.next) return
    this.sync()
    const revision = ++this.revision
    this.throttle = Date.now() + 5000
    this.next = Date.now() + 86400000
    try {
      const entries = await api.list(android)
      if (revision !== this.revision || this.ws.closedSession) return
      this.remote = entries
      this.sync()
    } catch {
      if (revision === this.revision) this.next = Date.now() + 600000
    }
  }

  changed(access = false) {
    if (access) {
      this.remote = []
      this.sync()
    }
    if (this.timer) return
    this.revision++
    this.timer = setTimeout(() => {
      this.timer = undefined
      this.next = 0
      void this.load()
    }, Math.max(400, this.throttle - Date.now()))
  }

  async dismiss(item: Announcement) {
    const api = this.ws.client.announcements
    if (!api || !this.ws.online || !this.entries.includes(item)) return
    await api.dismiss(item)
    if (this.ws.closedSession) return
    this.revision++
    this.remote = this.remote.filter(row => row.id !== item.id)
    this.sync()
  }

  stop() {
    this.revision++
    clearTimeout(this.timer)
    clearTimeout(this.expiry)
    this.remote = []
    this.items.value = []
  }
}
