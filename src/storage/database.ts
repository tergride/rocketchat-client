import { openDB, type DBSchema } from 'idb'
import { roomPreview } from '../domain/history'
import { decode64, encode64 } from '../domain/base64'
import type { Draft, HistoryRange, MediaKind, Message, Outgoing, Room } from '../domain/model'
import type { Preferences } from '../domain/settings'
import { ClientError } from '../domain/errors'
import { checkSpace, eviction, summarize, type EntryKind, type Metadata } from './limits'
import type { DeliveredNotice } from '../domain/notices'
import { digest } from '../domain/digest'
import { seal, unseal, type Sealed } from './secure'
import { nativeRecords } from '../platform/records'
import { AndroidRecords, type Write } from './android'

interface Schema extends DBSchema {
  registry: { key: string; value: string }
  meta: { key: string; value: Metadata; indexes: { account: string; group: string; kind: EntryKind; chronological: [string, number, string] } }
  body: { key: string; value: Sealed | Blob }
  previewKeys: { key: string; value: CryptoKey }
}

function open(name: string) {
  return openDB<Schema>(name, 3, {
    upgrade(db, previous, _next, tx) {
      if (previous < 2) db.createObjectStore('registry')
      const records = previous ? tx.objectStore('meta') : db.createObjectStore('meta', { keyPath: 'id' })
      if (!previous) {
        records.createIndex('group', 'group')
        records.createIndex('account', 'account')
        records.createIndex('kind', 'kind')
        db.createObjectStore('body')
        db.createObjectStore('previewKeys')
      }
      records.createIndex('chronological', ['group', 'time', 'id'])
    },
  })
}

type Database = Awaited<ReturnType<typeof open>>
type Filter = 'history' | 'media' | MediaKind | 'account'
export type HistoryKey = Pick<Metadata, 'time' | 'id'>
export interface ReadingPosition { mid: string; top: number; thread?: string; range?: HistoryRange }
export interface RoomSync {
  rid: string
  since: number
  viewed: number
  more: boolean
  oldest?: number
  oldestOffset?: number
  mediaChecked?: true
  showThreads?: boolean
  positions?: ReadingPosition[]
}
export interface SavedDraft { key: string; draft: Draft }
const address = (account: string, type: EntryKind, key: string) => JSON.stringify([account, type, key])
const isMedia = (id: string) => JSON.parse(id)[1] === 'media'
const blocked = () => new ClientError('storage', 'errors.saveData')

async function space(): Promise<number | undefined> {
  const capacity = await globalThis.navigator?.storage?.estimate?.().catch(() => undefined)
  if (capacity?.quota !== undefined && capacity.usage !== undefined) return capacity.quota - capacity.usage
}

export class DeviceStorage {
  private connection?: Promise<Database>
  private pending: Promise<unknown> = Promise.resolve()

  private readonly native = nativeRecords ? new AndroidRecords(
    async () => ({ registry: await (await this.db()).get('registry', 'accounts'), rows: this.legacyRows() }),
    () => this.clearLegacy(),
  ) : undefined

  constructor(private readonly name = 'rcclient-v1') {}

  private async *legacyRows(): AsyncIterable<Write[]> {
    const db = await this.db()
    let after: string | undefined
    while (true) {
      const page: Metadata[] = await db.getAll('meta', after ? IDBKeyRange.lowerBound(after, true) : undefined, 100)
      if (!page.length) return
      after = page.at(-1)!.id
      const rows = page.filter(meta => meta.kind !== 'media')
      const tx = db.transaction('body')
      const writes = await Promise.all(rows.map(async meta => {
        const body = await tx.store.get(meta.id)
        if (!body) throw blocked()
        return { meta, body }
      }))
      await tx.done
      yield writes
    }
  }

  private async clearLegacy() {
    const tx = (await this.db()).transaction(['registry', 'meta', 'body'], 'readwrite')
    await tx.objectStore('registry').delete('accounts')
    let cursor = await tx.objectStore('meta').openCursor()
    while (cursor) {
      if (cursor.value.kind !== 'media') {
        await tx.objectStore('body').delete(cursor.primaryKey)
        await cursor.delete()
      }
      cursor = await cursor.continue()
    }
    await tx.done
  }

  private db() {
    this.connection ??= open(this.name)
    return this.connection
  }

  // Schedule encryption and the transaction together, so a slow save cannot undo a later cancellation.
  serial<T>(work: () => Promise<T>): Promise<T> {
    const next = this.pending.then(work, work).catch(error => {
      if (error instanceof ClientError) throw error
      throw blocked()
    })
    this.pending = next.catch(() => undefined)
    return next
  }

  async close() {
    await this.pending
    const db = await this.connection
    db?.close()
    this.connection = undefined
  }

  async registry() {
    if (this.native) return this.native.registry()
    return (await this.db()).get('registry', 'accounts')
  }

  saveRegistry(value: string) {
    return this.serial(async () => {
      if (this.native) return this.native.saveRegistry(value)
      const tx = (await this.db()).transaction('registry', 'readwrite', { durability: 'strict' })
      await Promise.all([tx.store.put(value, 'accounts'), tx.done])
    })
  }

  async previewKey(account: string) {
    const db = await this.db()
    const old = await db.get('previewKeys', account)
    if (old) return old
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    await db.put('previewKeys', key, account)
    return key
  }

  async entries(account?: string) {
    if (this.native) {
      const durable = await this.native.list({ account })
      const media = await this.db().then(db => db.getAllFromIndex('meta', 'kind', 'media')).catch(() => [])
      return durable.concat(account ? media.filter(item => item.account === account) : media)
    }
    const db = await this.db()
    return account ? db.getAllFromIndex('meta', 'account', account) : db.getAll('meta')
  }

  async usage() { return summarize(await this.entries()) }

  pendingWork(account: string) {
    return this.serial(async () => {
      if (this.native) {
        const drafts = await this.native.list({ account, kind: 'draft' }, 1)
        const posts = await this.native.list({ account, kind: 'post' }, 1)
        return { drafts: !!drafts.length, posts: !!posts.length }
      }
      const db = await this.db()
      const count = (kind: 'draft' | 'post') => db.countFromIndex('meta', 'group', address(account, kind, ''))
      const [drafts, posts] = await Promise.all([count('draft'), count('post')])
      return { drafts: !!drafts, posts: !!posts }
    })
  }

  async group(key: string) {
    if (this.native && !isMedia(key)) return this.native.list({ group: key })
    return (await this.db()).getAllFromIndex('meta', 'group', key)
  }
  async syncEntries(account: string) {
    if (this.native) return this.native.list({ kind: 'sync', account })
    // Checkpoints are grouped by room. Read only their metadata before opening this account's records.
    const entries = await (await this.db()).getAllFromIndex('meta', 'kind', 'sync')
    return entries.filter(row => row.account === account)
  }

  async historyPage(group: string, before?: HistoryKey, count = 160) {
    if (this.native) {
      const rows = await this.native.list({ group, history: true, before }, count + 1)
      const more = rows.length > count
      if (more) rows.pop()
      const last = rows.at(-1)
      return { rows, next: last && more ? { time: last.time, id: last.id } : undefined }
    }
    const db = await this.db()
    const tx = db.transaction('meta')
    // Exclude the exact previous key, including its id when timestamps coincide.
    const upper = before ? [group, before.time, before.id] : [group, []]
    const range = IDBKeyRange.bound([group], upper, false, true)
    let cursor = await tx.store.index('chronological').openCursor(range, 'prev')
    const rows: Metadata[] = []
    while (cursor && rows.length < count) {
      rows.push(cursor.value)
      cursor = await cursor.continue()
    }
    await tx.done
    const last = rows.at(-1)
    const next = last && cursor ? { time: last.time, id: last.id } : undefined
    return { rows, next }
  }

  async get(id: string) {
    if (this.native && !isMedia(id)) return (await this.native.read([id]))[0]
    return (await this.db()).get('body', id)
  }

  async batch(rows: Metadata[]) {
    if (this.native) return this.native.read(rows.map(row => row.id))
    const tx = (await this.db()).transaction('body')
    const reads = rows.map(row => tx.store.get(row.id))
    const [values] = await Promise.all([Promise.all(reads), tx.done])
    return values
  }

  async commit(put: Write[], remove: string[] = [], outboxLimit?: number) {
    if (!put.length && !remove.length) return
    const copies = put.filter(write => write.meta.kind === 'copy')
    if (this.native) {
      if (copies.length) {
        const used = (await this.native.list({ kind: 'copy' })).reduce((n, item) => n + item.bytes, 0)
        checkSpace(copies.reduce((sum, item) => sum + item.meta.bytes, 0), used, outboxLimit ?? 0, await this.native.space())
      }
      const durable = put.filter(item => item.meta.kind !== 'media')
      const deleted = remove.filter(id => !isMedia(id))
      if (durable.length || deleted.length) await this.native.commit(durable, deleted)
      put = put.filter(item => item.meta.kind === 'media')
      remove = remove.filter(isMedia)
      if (!put.length && !remove.length) return
    }
    const db = await this.db()
    const free = copies.length ? await space() : undefined
    const tx = db.transaction(['meta', 'body'], 'readwrite')
    const meta = tx.objectStore('meta')
    const body = tx.objectStore('body')
    try {
      if (copies.length) {
        const used = (await meta.index('kind').getAll('copy')).reduce((n, item) => n + item.bytes, 0)
        checkSpace(copies.reduce((sum, item) => sum + item.meta.bytes, 0), used, outboxLimit ?? 0, free)
      }
      const ops = remove.flatMap(id => [meta.delete(id), body.delete(id)])
      await Promise.all([...ops, ...put.flatMap(write => [meta.put(write.meta), body.put(write.body, write.meta.id)]), tx.done])
    } catch (error) {
      try { tx.abort() } catch { /* An IDB error may already have rolled back both stores. */ }
      await tx.done.catch(() => undefined)
      throw error
    }
  }

  async touch(id: string) {
    const db = await this.db()
    const tx = db.transaction('meta', 'readwrite')
    const row = await tx.store.get(id)
    if (row) await tx.store.put({ ...row, viewed: Date.now() })
    await tx.done
  }

  trim(limits: Preferences, now = Date.now()) {
    return this.serial(async () => {
      const expired = eviction(await this.entries(), limits, now)
      await this.commit([], expired)
      return expired.length
    })
  }

  clear(filter: Filter, account?: string) {
    return this.serial(async () => {
      const entries = await this.entries(account)
      const removed = entries.filter(row => {
        if (filter === 'account') return !!account
        if (filter === 'history') return row.kind === 'message' || row.kind === 'sync' || row.kind === 'emoji'
        return row.kind === 'media' && (filter === 'media' || row.media === filter)
      })
      await this.commit([], removed.map(item => item.id))
      if (!this.native && account && filter === 'account') await (await this.db()).delete('previewKeys', account)
    })
  }
}

export class AccountStorage {
  constructor(private readonly db: DeviceStorage, readonly account: string, private readonly key: CryptoKey) {}

  // The pending intent can outlive the process. Bind its destination to this account and OS notice.
  async noticeTicket(notice: number, rid: string, id: string) {
    const sealed = await seal(this.key, JSON.stringify(['notice', this.account, notice]), { rid, id })
    return [this.account, encode64(sealed.iv), encode64(sealed.data)].join('.')
  }

  async noticeDestination(notice: number, ticket: string) {
    if (ticket.length > 4096 || !Number.isSafeInteger(notice) || notice < 2) return
    const parts = ticket.split('.')
    const [account, iv, data] = parts
    if (parts.length !== 3 || account !== this.account || !iv || !data) return
    try {
      const target = await unseal<{ rid?: unknown; id?: unknown }>(
        this.key, JSON.stringify(['notice', this.account, notice]), { iv: decode64(iv), data: decode64(data).buffer },
      )
      if (typeof target?.rid === 'string' && target.rid && typeof target.id === 'string' && target.id) {
        return { key: account, rid: target.rid, id: target.id }
      }
    } catch { return }
  }

  private id(kind: EntryKind, key: string) { return address(this.account, kind, key) }

  private async write(kind: EntryKind, key: string, value: unknown, props: Partial<Metadata> = {}): Promise<Write> {
    const id = this.id(kind, key)
    const body = value instanceof Blob ? value : await seal(this.key, id, value)
    const bytes = body instanceof Blob ? body.size : body.iv.byteLength + body.data.byteLength
    return {
      meta: {
        id, account: this.account, group: this.id(kind, props.rid ?? ''), bytes, kind,
        time: Date.now(), viewed: Date.now(), ...props,
      },
      body,
    }
  }

  private async read<T>(id: string) {
    const data = await this.db.get(id)
    if (!data || data instanceof Blob) return
    return unseal<T>(this.key, id, data)
  }

  private async all<T>(kind: 'draft' | 'post' | 'sync') {
    const rows = kind === 'sync' ? await this.db.syncEntries(this.account) : await this.db.group(this.id(kind, ''))
    const result: T[] = []
    for (let i = 0; i < rows.length; i += 100) {
      const batch = rows.slice(i, i + 100)
      const values = await this.db.batch(batch)
      const items = await Promise.all(values.map((value, index) =>
        !value || value instanceof Blob ? undefined : unseal<T>(this.key, batch[index]!.id, value)))
      for (const item of items) if (item !== undefined) result.push(item)
    }
    return result
  }

  deliveredNotices() { return this.read<DeliveredNotice[]>(this.id('notice', 'delivered')) }

  saveDeliveredNotices(items: DeliveredNotice[]) {
    return this.db.serial(async () => items.length
      ? this.db.commit([await this.write('notice', 'delivered', items)])
      : this.db.commit([], [this.id('notice', 'delivered')]))
  }

  recentEmoji() { return this.read<string[]>(this.id('emoji', 'recent')) }

  saveRecentEmoji(codes: string[]) {
    return this.db.serial(async () => codes.length
      ? this.db.commit([await this.write('emoji', 'recent', codes)])
      : this.db.commit([], [this.id('emoji', 'recent')]))
  }

  rooms() { return this.read<Room[]>(this.id('rooms', 'list')) }
  drafts() { return this.all<SavedDraft>('draft') }
  posts() { return this.all<Outgoing>('post') }
  syncData() { return this.all<RoomSync>('sync') }
  async messagePage(rid: string, before?: HistoryKey) {
    const { rows, next } = await this.db.historyPage(this.id('message', rid), before)
    const values = await this.db.batch(rows)
    const messages = await Promise.all(values.map((value, i) => value && !(value instanceof Blob)
      ? unseal<Message>(this.key, rows[i]!.id, value) : undefined))
    return { messages: messages.filter((row): row is Message => !!row && row.rid === rid && !row.encrypted), next }
  }

  async *messagePages(rid: string, before?: HistoryKey) {
    do {
      const page = await this.messagePage(rid, before)
      yield page
      before = page.next
    } while (before)
  }

  saveRooms(rooms: Room[]) {
    const summary = rooms.map(room => ({ ...room, ...roomPreview(), keyState: undefined, classification: undefined }))
    return this.db.serial(async () => this.db.commit([await this.write('rooms', 'list', summary)]))
  }

  saveDraft(key: string, draft?: Draft) {
    return this.db.serial(async () => draft
      ? this.db.commit([await this.write('draft', key, { key, draft })])
      : this.db.commit([], [this.id('draft', key)]))
  }

  saveChanges(sync: RoomSync, changed: Message[], deleted: string[] = []) {
    const { rid } = sync
    const state = { ...sync }
    return this.db.serial(async () => {
      const rows = await Promise.all(changed.filter(m => m.rid === rid && !m.encrypted && !m.private)
        .map(m => this.write('message', JSON.stringify([rid, m.id]), m, { rid, time: m.time, viewed: state.viewed })))
      const removals = deleted.map(id => this.id('message', JSON.stringify([rid, id])))
      await this.db.commit([...rows, await this.write('sync', rid, state, { rid, viewed: state.viewed })], removals)
    })
  }

  forgetMedia(rid: string) {
    return this.db.serial(async () => {
      const ids = (await this.db.entries(this.account)).filter(meta => meta.rid === rid && meta.kind === 'media')
      await this.db.commit([], ids.map(row => row.id))
    })
  }

  forgetRoom(rid: string) {
    return this.db.serial(async () => {
      const ids = (await this.db.entries(this.account)).filter(meta => meta.rid === rid && (meta.kind === 'message' || meta.kind === 'media'))
      await this.db.commit([], [this.id('sync', rid), ...ids.map(row => row.id)])
    })
  }

  enqueue(posts: { item: Outgoing; data?: Blob }[], limitMB: number, draft?: string) {
    return this.db.serial(async () => {
      const writes: Write[] = []
      for (const { item, data } of posts) {
        writes.push(await this.write('post', item.id, item))
        if (data) writes.push(await this.write('copy', item.id, data, { rid: item.rid }))
      }
      await this.db.commit(writes, draft ? [this.id('draft', draft)] : [], limitMB)
    })
  }

  savePost(post: Outgoing) { return this.enqueue([{ item: { ...post, file: post.file && { ...post.file } } }], 0) }

  removePost(id: string) {
    return this.db.serial(() => this.db.commit([], [this.id('post', id), this.id('copy', id)]))
  }

  async copy(id: string) {
    const body = await this.db.get(this.id('copy', id))
    return body instanceof Blob ? body : undefined
  }

  async media(rid: string, path: string, viewed: boolean) {
    const id = this.id('media', await digest(JSON.stringify([rid, path])))
    const value = await this.db.get(id)
    if (value instanceof Blob) {
      if (viewed) await this.db.touch(id)
      return value
    }
  }

  saveMedia(rid: string, path: string, media: MediaKind, data: Blob) {
    return this.db.serial(async () => {
      const key = await digest(JSON.stringify([rid, path]))
      await this.db.commit([await this.write('media', key, data, { rid, media })])
    })
  }
}
