import { chatDefaults, type ChatPreferences } from '../../domain/chat-preferences'
import { shallowReactive, shallowRef } from 'vue'
import { ClientError, problem } from '../../domain/errors'
import type { AvatarSelection, OwnProfile, ProfilePatch, Verification } from '../../domain/profile'
import type { Client, Identity, Presence, ThreadPreference, User } from '../../domain/model'

type Account = Pick<Client, 'chatPreferences' | 'savePreferences' | 'ownProfile' | 'asset' | 'pushInfo' | 'setPreference' | 'setStatus'>

export class AccountActions {
  private readonly options = shallowRef<ChatPreferences>(chatDefaults)
  get preferences() { return this.options.value }

  syncPreferences() {
    this.options.value = this.api.chatPreferences ?? this.identity.server.chatDefaults ?? chatDefaults
  }

  async savePreferences(data: Partial<ChatPreferences>) {
    if (!this.api.savePreferences || this.stopped) throw new ClientError('unsupported')
    const next = await this.api.savePreferences(data)
    if (!this.stopped) this.options.value = next
  }

  private readonly avatarTags = shallowReactive(new Map<string, string>())
  private readonly avatars = new Map<string, Promise<Blob | undefined>>()
  private preview?: { key: string; image: Promise<Blob | undefined>; timer: ReturnType<typeof setTimeout> }

  private readonly waiting: (() => void)[] = []
  private running = 0
  private stopped = false
  private statusSnapshot?: { profile: OwnProfile; until: number }

  constructor(
    private readonly api: Account,
    private readonly identity: Identity,
    private readonly profiles: Map<string, User>,
    private readonly saved: () => void,
  ) { this.syncPreferences() }

  stop() {
    this.stopped = true
    this.statusSnapshot = undefined
    for (const proceed of this.waiting.splice(0)) proceed()
    this.avatars.clear()
    this.clearPreview()
    this.avatarTags.clear()
  }

  private clearPreview() {
    clearTimeout(this.preview?.timer)
    this.preview = undefined
  }

  private async fetchAvatar(username: string, room?: { id: string; tag: string }, full = false) {
    if (this.running >= 3) await new Promise<void>(resolve => this.waiting.push(resolve))
    else this.running++
    if (this.stopped) return
    const tag = room?.tag || this.avatarTags.get(username)
    const query = '?size=' + (full ? 1024 : 96) + (tag ? '&etag=' + encodeURIComponent(tag) : '')
    const limit = 5 * 1024 * 1024
    try {
      if (room) return await this.api.asset('/avatar/room/' + encodeURIComponent(room.id) + query, limit)
      if (username === this.identity.user.username) {
        try {
          return await this.api.asset('/avatar/uid/' + encodeURIComponent(this.identity.user.id) + query, limit)
        } catch (error) {
          if (!['missing', 'unsupported'].includes(problem(error).reason)) throw error
        }
      }
      return await this.api.asset('/avatar/' + encodeURIComponent(username) + query, limit)
    } catch { return }
    finally {
      const next = this.waiting.shift()
      if (next) next()
      else this.running--
    }
  }

  avatar(username: string, room?: { id: string; tag: string }, full = false) {
    if (this.stopped || !username || username.includes('/') || room?.id.includes('/')) return
    const key = room ? '/room/' + room.id + '/' + room.tag : username
    if (full) {
      // Keep at most one large image per account, outside the thumbnail cache.
      if (this.preview?.key === key) return this.preview.image
      this.clearPreview()
      const image = this.fetchAvatar(username, room, true).then(blob => {
        if (!blob && this.preview?.image === image) this.clearPreview()
        return blob
      })
      this.preview = { key, image, timer: setTimeout(() => this.clearPreview(), 60000) }
      return image
    }
    const cached = this.avatars.get(key)
    if (cached) return cached
    if (this.avatars.size >= 160) this.avatars.delete(this.avatars.keys().next().value!)
    const image = this.fetchAvatar(username, room).then(blob => {
      if (!blob) setTimeout(() => {
        if (this.avatars.get(key) === image) this.avatars.delete(key)
      }, 60000)
      return blob
    })
    this.avatars.set(key, image)
    return image
  }

  get profile() {
    if (!this.api.ownProfile) throw new ClientError('unsupported')
    return this.api.ownProfile
  }

  async statusProfile() {
    // Reuse the same snapshot when moving from the quick picker to the editor.
    const snapshot = this.statusSnapshot
    const now = Date.now()
    if (snapshot && snapshot.until > now) return structuredClone(snapshot.profile)
    const profile = await this.profile.load()
    if (!this.stopped) {
      this.statusSnapshot = { profile, until: Math.min(now + 15000, profile.expiresAt ?? Infinity) }
      setTimeout(() => {
        if (this.statusSnapshot?.profile === profile) this.invalidateStatus()
      }, 15000)
    }
    return structuredClone(profile)
  }

  invalidateStatus() { this.statusSnapshot = undefined }

  avatarVersion(username?: string) {
    return username ? this.avatarTags.get(username) : undefined
  }

  refreshAvatar(username: string, tag: string) {
    if (this.stopped || !username || username.includes('/') || tag && tag === this.avatarTags.get(username)) return
    if (this.avatarTags.size >= 320) this.avatarTags.delete(this.avatarTags.keys().next().value!)
    this.avatars.delete(username)
    if (this.preview?.key === username) this.clearPreview()
    this.avatarTags.set(username, tag || String(Date.now()))
  }

  async changeAvatar(value: AvatarSelection) {
    const { username } = this.identity.user
    const before = this.avatarVersion(username)
    await this.profile.avatar(value)
    if (before === this.avatarVersion(username)) this.refreshAvatar(username, '')
  }

  updateName(user: Pick<User, 'id' | 'name' | 'username'>) {
    if (this.stopped) return
    const own = user.id === this.identity.user.id
    const profile = own ? this.identity.user : [...this.profiles.values()].find(record => record.id === user.id)
    if (!profile) return
    const previous = profile.username
    if (user.username !== previous) {
      if (this.preview?.key === previous || this.preview?.key === user.username) this.clearPreview()
      this.avatars.delete(previous)
      this.avatars.delete(user.username)
      this.profiles.delete(previous)
    }
    Object.assign(profile, { name: user.name, username: user.username })
    this.profiles.set(user.username, profile)
    if (own) this.saved()
  }

  async updateProfile(patch: ProfilePatch, verification?: Verification) {
    const user = await this.profile.update(patch, verification)
    if (user.id === this.identity.user.id) this.updateName(user)
  }

  private pushCheck?: { until: number; request: Promise<{ enabled: boolean; standard: boolean } | undefined> }

  pushInfo() {
    if (!this.api.pushInfo || this.stopped) return
    if (this.pushCheck && this.pushCheck.until > Date.now()) return this.pushCheck.request
    const request = this.api.pushInfo().catch(() => undefined)
    this.pushCheck = { until: Date.now() + 15000, request }
    return request
  }

  async setPreference(value: ThreadPreference) {
    await this.api.setPreference(value)
    this.identity.preference = value
  }

  async setStatus(status: Presence, text?: string, expiresAt?: string) {
    const statusText = text?.trim()
    await this.api.setStatus(status, statusText, expiresAt)
    this.invalidateStatus()
    this.identity.user.status = status
    if (statusText !== undefined) this.identity.user.statusText = statusText
    this.profiles.set(this.identity.user.username, this.identity.user)
    this.saved()
  }
}
