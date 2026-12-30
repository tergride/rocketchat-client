import type { TextKey } from '../i18n/catalog'
import * as v from 'valibot'
import type { Identity } from '../domain/model'
import type { AccountSettings } from '../domain/settings'
import type { DeviceStorage } from './database'
import { nativeRecords } from '../platform/records'
import { accountSettings } from './preferences'
import { accountKey } from './secure'

export interface Profile {
  identity: Identity
  status: 'active' | 'locked' | 'hidden'
  room: string
  settings: AccountSettings
}

const key = 'rcclient.accounts.v1'
const required = v.pipe(v.string(), v.nonEmpty())
const preference = v.picklist(['always', 'never', 'default'])
const profile = v.object({
  status: v.picklist(['active', 'locked', 'hidden']),
  room: v.fallback(v.string(), ''),
  settings: accountSettings,
  identity: v.object({
    key: required, preference,
    required: v.optional(v.picklist(['username', 'password', 'factor'])),
    user: v.object({
      id: required, name: v.string(), username: required,
      status: v.optional(v.picklist(['online', 'busy', 'away', 'offline'])),
    }),
    server: v.object({
      url: required, name: v.string(), version: required, build: v.optional(v.string()),
      messageRules: v.fallback(v.optional(v.object({
        edit: v.boolean(), remove: v.boolean(), pin: v.boolean(), star: v.boolean(),
        editMinutes: v.number(), deleteMinutes: v.number(), upload: v.boolean(), direct: v.boolean(),
        video: v.boolean(), audio: v.boolean(), allow: v.array(v.string()), deny: v.array(v.string()),
      })), undefined),
      convertLongText: v.optional(v.boolean()), shareLocation: v.optional(v.boolean()),
      katex: v.optional(v.object({ parenthesis: v.boolean(), dollar: v.boolean() })),
      hiddenEvents: v.optional(v.array(v.string())), retention: v.optional(v.boolean()),
      loginForm: v.boolean(), readOnly: v.optional(v.boolean()),
      colorPreview: v.optional(v.boolean()), groupingSeconds: v.optional(v.number()), slackBridge: v.optional(v.boolean()), translate: v.optional(v.boolean()),
      threadDefault: preference, directLimit: v.optional(v.number()), selfDM: v.optional(v.boolean()), maxMessage: v.number(), maxFile: v.number(),
      threads: v.boolean(), discussions: v.optional(v.boolean()),
      encryption: v.optional(v.object({
        enabled: v.boolean(), disabledByServer: v.optional(v.boolean()), defaultPrivate: v.boolean(), forcePrivate: v.boolean(), files: v.boolean(),
        allowUnencrypted: v.optional(v.boolean()), mentions: v.optional(v.boolean()),
      })),
    }),
  }),
})
const envelope = v.object({
  version: v.optional(v.picklist([1, 2])),
  revision: v.optional(v.pipe(v.number(), v.safeInteger(), v.minValue(0)), 0),
  selected: v.optional(v.string(), ''),
  accounts: v.array(v.unknown()),
})

async function decode(raw: string) {
  const parsed = v.safeParse(envelope, JSON.parse(raw))
  if (!parsed.success) throw new Error('Invalid registry')
  const accounts: Profile[] = []
  const keys = new Set<string>()
  for (const item of parsed.output.accounts) {
    const entry = v.safeParse(profile, item)
    if (!entry.success) continue
    const { user, server, key } = entry.output.identity
    if (keys.has(key) || await accountKey(server.url, user.id).catch(() => undefined) !== key) continue
    accounts.push(entry.output)
    keys.add(key)
  }
  return { ...parsed.output, accounts, partial: accounts.length !== parsed.output.accounts.length }
}

export class AccountRegistry {
  private revision = 0
  private writable = false
  private pending = Promise.resolve()

  constructor(
    private readonly db: Pick<DeviceStorage, 'registry' | 'saveRegistry'>,
    private readonly notice: (message: TextKey) => void,
    private readonly local = () => localStorage,
  ) {}

  async load() {
    const candidates = []
    let damaged = false
    for (const read of [() => this.db.registry(), () => this.local().getItem(key)]) {
      try {
        const raw = await read()
        if (raw != null) candidates.push(await decode(raw))
      } catch { damaged = true }
    }
    const newest = candidates.sort((a, b) => b.revision - a.revision)[0]
    this.revision = newest?.revision ?? 0
    // A failed read is not an empty account list. Keep the originals for recovery.
    this.writable = !damaged && !newest?.partial
    if (!this.writable) this.notice('errors.partialRegistry')
    return newest ?? { accounts: [], selected: '' }
  }

  save(selected: string, profiles: Profile[]) {
    if (!this.writable) return this.pending
    const accounts = profiles.map(p => ({
      ...p, identity: { ...p.identity, user: { ...p.identity.user, statusText: undefined } },
    }))
    const raw = JSON.stringify({ version: 2, revision: ++this.revision, selected, accounts })
    this.pending = this.pending.then(async () => {
      try { await this.db.saveRegistry(raw) }
      catch {
        if (nativeRecords) {
          this.notice('errors.saveAccounts')
          return
        }
        try { this.local().setItem(key, raw) }
        catch { this.notice('errors.saveAccounts') }
        return
      }
      try { this.local().removeItem(key) } catch { /* Older revisions lose on startup. */ }
    })
    return this.pending
  }
}
