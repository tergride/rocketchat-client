import type { Client, Identity, Presence, ThreadPreference, User } from '../../domain/model'

type Account = Pick<Client, 'asset' | 'pushInfo' | 'setPreference' | 'setStatus'>

export class AccountActions {
  private readonly avatars = new Map<string, Promise<Blob | undefined>>()

  constructor(
    private readonly api: Account,
    private readonly identity: Identity,
    private readonly profiles: Map<string, User>,
  ) {}

  avatar(username: string) {
    if (!username || username.includes('/')) return
    const cached = this.avatars.get(username)
    if (cached) return cached
    if (this.avatars.size >= 160) this.avatars.delete(this.avatars.keys().next().value!)
    const image = this.api.asset('/avatar/' + encodeURIComponent(username) + '?size=96', 768000)
      .catch(() => { this.avatars.delete(username); return undefined })
    this.avatars.set(username, image)
    return image
  }

  pushInfo() { return this.api.pushInfo?.().catch(() => undefined) }

  async setPreference(value: ThreadPreference) {
    await this.api.setPreference(value)
    this.identity.preference = value
  }

  async setStatus(status: Presence, text: string) {
    const statusText = text.trim()
    await this.api.setStatus(status, statusText)
    Object.assign(this.identity.user, { status, statusText })
    this.profiles.set(this.identity.user.username, this.identity.user)
  }
}
