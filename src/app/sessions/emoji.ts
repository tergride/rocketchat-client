import { shallowRef } from 'vue'
import type { AccountStorage } from '../../storage/database'
import type { Client, CustomEmoji } from '../../domain/model'

// Scoped to a single authenticated session. Aliases share a file and an in-flight request.
export class WorkspaceEmojis {
  private loading?: Promise<Map<string, CustomEmoji>>
  private refreshAfter = 0
  private readonly images = new Map<string, Promise<Blob | undefined>>()
  private readonly queue: (() => void)[] = []
  private running = 0
  private stopped = false

  private readonly history = shallowRef<string[]>([])
  private changed = false

  constructor(private readonly api: Pick<Client, 'customEmojis' | 'asset'>,
    private readonly disk?: Pick<AccountStorage, 'recentEmoji' | 'saveRecentEmoji'>) {
    void disk?.recentEmoji?.().then(list => {
      if (!this.stopped && !this.changed && Array.isArray(list)) {
        this.history.value = list.filter(entry => typeof entry === 'string' && entry.length <= 100).slice(0, 24)
      }
    }).catch(() => undefined)
  }

  get recent() { return this.history.value }

  remember(code: string) {
    if (!code || this.stopped || code.length > 100) return
    this.changed = true
    this.history.value = [code, ...this.recent.filter(entry => entry !== code)].slice(0, 24)
    void this.disk?.saveRecentEmoji(this.history.value).catch(() => undefined)
  }

  clearRecent(save = true) {
    this.changed = true
    this.history.value = []
    if (save && !this.stopped) void this.disk?.saveRecentEmoji([]).catch(() => undefined)
  }

  async list() {
    return [...new Set([...(await this.catalogue()).values()].map(entry => ':' + entry.name + ':'))]
  }

  private readonly codes = shallowRef(new Map<string, CustomEmoji>())
  private readonly changedAt = shallowRef(0)
  private refresh?: ReturnType<typeof setTimeout>
  private nextRefresh = 0

  get revision() { return this.changedAt.value }
  version(code: string) { return this.codes.value.get(code.toLowerCase())?.path }

  changedOnServer() {
    if (this.stopped || !this.loading) return
    // An upload is announced before file storage completes and once more with its final ETag.
    clearTimeout(this.refresh)
    this.refresh = setTimeout(() => {
      this.nextRefresh = Date.now() + 2500
      this.refreshAfter = 0
      void this.catalogue()
    }, Math.max(700, this.nextRefresh - Date.now()))
  }

  invalidate() {
    clearTimeout(this.refresh)
    this.loading = undefined
    this.images.clear()
    if (!this.stopped && this.codes.value.size) void this.catalogue()
  }

  stop() {
    this.stopped = true
    this.invalidate()
    this.codes.value.clear()
    for (const release of this.queue.splice(0)) release()
  }

  private updateRecent(entries: CustomEmoji[], byCode: Map<string, CustomEmoji>) {
    if (!this.recent.length || !this.codes.value.size) return
    const names = new Map(entries.filter(item => item.id).map(item => [item.id, ':' + item.name + ':']))
    const updated = new Set<string>()
    for (const code of this.recent) {
      const key = code.toLowerCase()
      const previous = this.codes.value.get(key)
      if (!previous) updated.add(code)
      else if (previous.id && names.has(previous.id)) updated.add(names.get(previous.id)!)
      else if (!previous.id && byCode.has(key)) updated.add(code)
    }
    const next = [...updated]
    if (this.recent.length === next.length && next.every((code, index) => this.recent[index] === code)) return
    this.history.value = next
    this.changed = true
    void this.disk?.saveRecentEmoji(next).catch(() => undefined)
  }

  private catalogue() {
    const now = Date.now()
    if (this.loading && now < this.refreshAfter) return this.loading
    if (this.stopped || !this.api.customEmojis) return Promise.resolve(new Map<string, CustomEmoji>())
    this.refreshAfter = now + 5 * 60000
    const request = this.api.customEmojis().then(entries => {
      const byCode = new Map<string, CustomEmoji>()
      for (const entry of entries) {
        for (const name of [entry.name, ...entry.aliases]) byCode.set(':' + name.toLowerCase() + ':', entry)
      }
      if (!this.stopped && request === this.loading) {
        this.updateRecent(entries, byCode)
        this.codes.value = byCode
        this.changedAt.value++
      }
      return byCode
    }).catch(() => {
      if (request === this.loading) this.refreshAfter = Date.now() + 60000
      return this.codes.value
    })
    this.loading = request
    return request
  }

  async search(query: string) {
    const term = query.toLowerCase().trim().replace(/^:|:$/g, '')
    if (!term) return []
    const entries = await this.catalogue()
    const matches = new Map<string, string>()
    const exact = entries.get(':' + term + ':')
    if (exact) matches.set(exact.path, ':' + exact.name + ':')
    for (const [code, entry] of entries) {
      if (code.includes(term)) matches.set(entry.path, ':' + entry.name + ':')
      if (matches.size >= 24) break
    }
    return [...matches.values()]
  }

  async image(code: string) {
    const entry = (await this.catalogue()).get(code.toLowerCase())
    if (this.stopped || !entry) return
    const cached = this.images.get(entry.path)
    if (cached) return cached
    if (this.images.size >= 96) this.images.delete(this.images.keys().next().value!)
    const request = this.download(entry).then(image => {
      if (!image) setTimeout(() => {
        if (this.images.get(entry.path) === request) this.images.delete(entry.path)
      }, 60000)
      return image
    })
    this.images.set(entry.path, request)
    return request
  }

  private async download(entry: CustomEmoji) {
    if (this.running >= 3) await new Promise<void>(resolve => this.queue.push(resolve))
    else this.running++
    if (this.stopped) return
    try {
      const image = await this.api.asset(entry.path, 2 * 1024 * 1024)
      // Some Rocket.Chat servers label GIFs as JPEG and return an SVG for missing files.
      if (image.type === 'image/svg+xml' && !entry.path.includes('.svg?')) return
      if (image.size && image.type.startsWith('image/')) return image
    } catch { /* The original shortcode remains readable when a file is unavailable. */ }
    finally {
      const next = this.queue.shift()
      if (next) next()
      else this.running--
    }
  }
}
