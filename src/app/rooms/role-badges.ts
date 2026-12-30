import { shallowRef, triggerRef } from 'vue'
import type { PublicRoleLabels, RoomApi } from '../../domain/room-tools'

export class RoleBadges {
  private readonly data = shallowRef<PublicRoleLabels>()
  private enabled = false
  private subscribed = false
  private waiting?: ReturnType<typeof setTimeout>
  private loading = false
  private stale = false
  private generation = 0
  private timer?: ReturnType<typeof setTimeout>

  constructor(private readonly api?: Pick<RoomApi, 'badges'>) {}

  labels(user: string, roomRoles: string[]) {
    const data = this.data.value
    if (!data) return roomRoles.filter(id => id === 'owner' || id === 'moderator' || id === 'leader')
    const room = roomRoles.map(id => data.room.get(id))
    const workspace = data.users.get(user)?.map(id => data.global.get(id)) ?? []
    return [...new Set([...room, ...workspace].filter((label): label is string => !!label))]
  }

  show(enabled: boolean) {
    if (this.enabled === enabled) return
    this.enabled = enabled
    if (!enabled) return this.clear()
    if (!this.api?.badges) return
    // A REST snapshot before the DDP subscription can miss a change. Keep a fallback for polling.
    if (this.subscribed) void this.load(false)
    else this.waiting = setTimeout(() => this.initial(), 2500)
  }

  subscription(ready: boolean) {
    if (this.subscribed === ready) return
    this.subscribed = ready
    if (!ready || !this.enabled) return
    if (this.waiting) this.initial()
    else this.invalidate()
  }

  private initial() {
    clearTimeout(this.waiting)
    this.waiting = undefined
    const refresh = this.stale
    this.stale = false
    void this.load(refresh)
  }

  private clear() {
    clearTimeout(this.waiting)
    this.waiting = undefined
    clearTimeout(this.timer)
    this.timer = undefined
    this.generation++
    this.loading = this.stale = false
    this.data.value = undefined
  }

  invalidate() {
    if (!this.enabled || this.timer) return
    if (this.loading || this.waiting) { this.stale = true; return }
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.load(true)
    }, 750)
  }

  private async load(refresh: boolean) {
    if (!this.api?.badges) return
    const generation = this.generation
    this.loading = true
    try {
      const data = await this.api.badges(refresh)
      if (this.generation === generation) this.data.value = data
    } catch {
      if (this.generation === generation) this.data.value = undefined
    } finally {
      if (this.generation === generation) {
        this.loading = false
        if (this.stale) { this.stale = false; this.invalidate() }
      }
    }
  }

  membership(user: string, role: string, grant: boolean) {
    const data = this.data.value
    if (!this.enabled) return
    if (this.loading || !data) return this.invalidate()
    if (!data.global.has(role)) return
    const ids = new Set(data.users.get(user))
    if (grant) ids.add(role)
    else ids.delete(role)
    if (ids.size) data.users.set(user, [...ids])
    else data.users.delete(user)
    triggerRef(this.data)
  }
}
