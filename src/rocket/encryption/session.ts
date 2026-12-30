import type { Encryption, Message, Room } from '../../domain/model'
import { digest } from '../../domain/digest'
import { array, availableFiles, decodeFile, decodeQuotes, object, required, rows, string, type Json } from '../decode'
import type { Transport } from '../transport'
import {
  createIdentity, createSession, decryptContent, encryptContent, encryptionError, protectPrivateKey,
  unlockIdentity, unwrapSession, wrapSession, type IdentityKeys, type SessionKey,
} from './codec'

interface KeyRecord {
  encrypted: boolean
  kid: string
  accepted: string
  suggested: string
  previous: Json[]
}

interface RoomKeys {
  current: SessionKey
  all: Map<string, SessionKey>
  dates: Map<string, string>
}

const needKey = () => encryptionError('errors.openKeys')
const modeChanged = () => encryptionError('errors.changedBeforeSend')

// These maps live for one signed-in account. Never attach them to a room, a cache record or a Vue view.
export class Keychain implements Encryption {
  private identity?: IdentityKeys
  private records = new Map<string, KeyRecord>()
  private keys = new Map<string, RoomKeys>()
  private pending = new Map<string, { kid: string; wrapped: string }>()
  private readonly requested = new Set<string>()
  private distribution?: ReturnType<typeof setTimeout>
  private nextBatch = 0
  private askOnUnlock = false
  private generation = 0

  constructor(private readonly api: Pick<Transport, 'get' | 'post'>, private readonly uid: string) {}

  private async pair() {
    const { public_key, private_key } = await this.api.get('e2e.fetchMyKeys')
    if (!public_key && !private_key) return
    if (!public_key || !private_key) throw encryptionError('errors.incompletePair')
    return { publicKey: required(public_key), stored: required(private_key) }
  }

  async state() {
    if (this.identity) return 'ready' as const
    return (await this.pair()) ? 'locked' as const : 'setup' as const
  }

  private async open(password: string) {
    const pair = await this.pair()
    if (!pair) throw encryptionError('errors.setupKeys')
    return unlockIdentity(this.uid, password, pair.publicKey, pair.stored)
  }

  async unlock(password: string) {
    const generation = this.generation
    const keys = await this.open(password)
    if (generation === this.generation) {
      this.identity = keys
      this.askOnUnlock = true
    }
  }

  private async store(identity: IdentityKeys, password: string, force: boolean, generation: number) {
    const protectedKey = await protectPrivateKey(this.uid, password, identity.privateKey)
    if (generation !== this.generation) throw needKey()
    await this.api.post('e2e.setUserPublicAndPrivateKeys', {
      public_key: identity.publicKey, private_key: protectedKey, force,
    })
    if (generation === this.generation) {
      this.identity = identity
      this.askOnUnlock = !force
    }
  }

  async create(password: string) {
    const generation = this.generation
    if (await this.pair()) throw encryptionError('errors.existingKeys')
    await this.store(await createIdentity(), password, false, generation)
  }

  async change(oldPassword: string, password: string) {
    const generation = this.generation
    await this.store(await this.open(oldPassword), password, true, generation)
  }

  async reset(method: string, code: string) {
    if (!['totp', 'email', 'password'].includes(method) || !code) throw encryptionError('errors.verification')
    await this.api.post('users.resetE2EKey', {}, { method, code: method === 'password' ? await digest(code) : code.trim() })
    this.lock()
  }

  lock() {
    this.generation++
    this.identity = undefined
    this.askOnUnlock = false
    clearTimeout(this.distribution)
    this.distribution = undefined
    this.requested.clear()
    this.nextBatch = 0
    this.pending.clear()
    this.keys.clear()
  }

  forget(rid: string) {
    this.requested.delete(rid)
    this.records.delete(rid)
    this.keys.delete(rid)
    this.pending.delete(rid)
  }

  async reconcile(rooms: Room[], source: Json[], subscriptions: Json[]) {
    const info = new Map(source.map(row => [row._id, row]))
    const subs = new Map(subscriptions.map(row => [row.rid, row]))
    const next = new Map<string, KeyRecord>()
    for (const room of rooms) {
      const sub = subs.get(room.id)
      if (!room.encrypted && !sub?.E2EKey && !sub?.E2ESuggestedKey) continue
      const record = {
        encrypted: room.encrypted,
        kid: string(info.get(room.id)?.e2eKeyId) || string(sub?.e2eKeyId),
        accepted: string(sub?.E2EKey), suggested: string(sub?.E2ESuggestedKey),
        previous: [...array(sub?.oldRoomKeys), ...array(sub?.suggestedOldRoomKeys)].map(object),
      }
      next.set(room.id, record)
      const old = this.records.get(room.id)
      if (old && (old.kid !== record.kid || old.accepted && old.accepted !== record.accepted)) this.keys.delete(room.id)
      if (record.accepted || record.kid && record.kid !== this.pending.get(room.id)?.kid) this.pending.delete(room.id)
    }
    for (const rid of this.records.keys()) if (!next.has(rid)) this.forget(rid)
    this.records = next
    for (const room of rooms) {
      if (!next.has(room.id)) continue
      room.keyState = this.identity ? 'waiting' : 'locked'
      if (!this.identity) continue
      const record = next.get(room.id)!
      if (!this.keys.has(room.id) && (record.accepted || record.suggested)) {
        // An unavailable or stale key must not block unencrypted rooms in this workspace.
        await this.importRoom(room.id, record, this.identity).catch(() => undefined)
      }
      if (this.keys.has(room.id)) {
        room.keyState = 'ready'
        const waiting = array(info.get(room.id)?.usersWaitingForE2EKeys).map(object)
        if (waiting.some(user => string(user.userId) && user.userId !== this.uid)) this.requestReceived(room.id, record.kid)
      }
    }
    if (this.identity && this.askOnUnlock) {
      this.askOnUnlock = false
      if ([...next].some(([rid, record]) => record.encrypted && record.kid && !record.accepted && !this.keys.has(rid))) {
        // The server also queues new public keys. A notification speeds up delivery to open rooms.
        void this.api.post('e2e.requestSubscriptionKeys').catch(() => undefined)
      }
    }
  }

  private async importRoom(rid: string, record: KeyRecord, identity: IdentityKeys) {
    let current: SessionKey | undefined
    if (record.accepted) {
      current = await unwrapSession(record.accepted, identity.privateKey, record.kid).catch(() => undefined)
    }
    if (!current && record.suggested) {
      const suggested = record.suggested
      try {
        current = await unwrapSession(suggested, identity.privateKey, record.kid)
      } catch {
        if (this.identity !== identity || this.records.get(rid) !== record || record.suggested !== suggested) return false
        await this.api.post('e2e.rejectSuggestedGroupKey', { rid })
        record.suggested = ''
        return false
      }
      if (this.identity !== identity || this.records.get(rid) !== record) return false
      await this.api.post('e2e.acceptSuggestedGroupKey', { rid })
      record.accepted = record.suggested
      record.suggested = ''
    }
    if (!current) return false
    const all = new Map([[current.kid, current]])
    const dates = new Map<string, string>()
    for (const row of record.previous) {
      const kid = string(row.e2eKeyId)
      if (!kid || all.has(kid)) continue
      const key = await unwrapSession(string(row.E2EKey), identity.privateKey, kid).catch(() => undefined)
      if (key) {
        all.set(kid, key)
        dates.set(kid, string(row.ts))
      }
    }
    if (this.identity !== identity || this.records.get(rid) !== record) return false
    this.keys.set(rid, { current, all, dates })
    return true
  }

  async prepare(rid: string, initialize: boolean) {
    const identity = this.identity
    const record = this.records.get(rid)
    if (!identity || !record?.encrypted) throw needKey()
    if (this.keys.has(rid)) return true
    if (record.accepted || record.suggested) {
      if (await this.importRoom(rid, record, identity)) return true
    }
    let pending = this.pending.get(rid)
    if (!pending && !record.kid && !record.accepted && !record.suggested && initialize) {
      const session = await createSession()
      const wrapped = await wrapSession(session, identity.publicKey)
      if (identity !== this.identity || this.records.get(rid) !== record) throw needKey()
      // The server atomically reserves the key ID. Another device may win this race.
      pending = { kid: session.kid, wrapped }
      this.pending.set(rid, pending)
    }
    if (pending && !record.kid && !record.accepted && !record.suggested && initialize) {
      // A lost response can mean the server already reserved this ID. Keep the same wrapped key.
      await this.api.post('e2e.setRoomKeyID', { rid, keyID: pending.kid })
      if (identity !== this.identity || this.pending.get(rid) !== pending) throw needKey()
      record.kid = pending.kid
    }
    if (pending && pending.kid === record.kid && identity === this.identity) {
      // Keep the wrapped key until the subscription confirms it, including on an interrupted POST.
      await this.api.post('e2e.updateGroupKey', { uid: this.uid, rid, key: pending.wrapped })
      record.accepted = pending.wrapped
      return this.importRoom(rid, record, identity)
    }
    await this.api.post('e2e.requestSubscriptionKeys')
    return false
  }

  requestReceived(rid: string, keyId: string) {
    if (!keyId || this.keys.get(rid)?.current.kid !== keyId || !this.records.get(rid)?.encrypted) return
    this.requested.add(rid)
    this.scheduleDistribution()
  }

  private scheduleDistribution() {
    if (!this.identity || !this.requested.size || this.distribution) return
    this.distribution = setTimeout(() => {
      const generation = this.generation
      this.nextBatch = Date.now() + 10000
      // Reconciliation retries pending requests. Manual sharing remains available if a server lacks the batch API.
      void this.distribute().catch(() => undefined).finally(() => {
        if (generation !== this.generation) return
        this.distribution = undefined
        this.scheduleDistribution()
      })
    }, Math.max(1000, this.nextBatch - Date.now()))
  }

  private async distribute() {
    const batch = new Map<string, RoomKeys>()
    for (const rid of this.requested) {
      this.requested.delete(rid)
      const keys = this.keys.get(rid)
      if (keys && this.records.get(rid)?.encrypted) batch.set(rid, keys)
      if (batch.size === 3) break
    }
    if (!batch.size) return
    // Never use a recipient or a public key supplied by a stream event.
    const response = await this.api.get('e2e.fetchUsersWaitingForGroupKey', { roomIds: [...batch.keys()] })
    const waiting = object(response.usersWaitingForE2EKeys)
    const entries = []
    for (const [rid, keys] of batch) {
      if (keys !== this.keys.get(rid)) continue
      const suggestions = await this.wrapForUsers(keys, array(waiting[rid]).map(object))
      if (suggestions.length) entries.push({ rid, keys, suggestions })
    }
    const valid = entries.filter(({ rid, keys }) => this.keys.get(rid) === keys && this.records.get(rid)?.encrypted)
    if (!valid.length) return
    const usersSuggestedGroupKeys = Object.fromEntries(valid.map(({ rid, suggestions }) => [rid, suggestions]))
    await this.api.post('e2e.provideUsersSuggestedGroupKeys', { usersSuggestedGroupKeys })
  }

  private async wrapForUsers(keys: RoomKeys, users: Json[]) {
    const suggestions = []
    for (const user of users) {
      const publicKey = string(user.public_key)
      const id = string(user._id)
      if (!id || id === this.uid || !publicKey) continue
      const key = await wrapSession(keys.current, publicKey).catch(() => undefined)
      if (!key) continue
      const oldKeys = []
      for (const [kid, ts] of keys.dates) {
        if (ts) oldKeys.push({ e2eKeyId: kid, ts, E2EKey: await wrapSession(keys.all.get(kid)!, publicKey) })
      }
      suggestions.push({ _id: id, key, oldKeys })
    }
    return suggestions
  }

  async share(rid: string) {
    const keys = this.keys.get(rid)
    if (!keys || !this.records.get(rid)?.encrypted) throw needKey()
    const result = await this.api.get('e2e.getUsersOfRoomWithoutKey', { rid })
    const suggestions = await this.wrapForUsers(keys, rows(result.users).map(user => ({
      _id: user._id, public_key: object(user.e2e).public_key,
    })))
    if (keys !== this.keys.get(rid) || !this.records.get(rid)?.encrypted) throw needKey()
    if (suggestions.length) {
      await this.api.post('e2e.provideUsersSuggestedGroupKeys', { usersSuggestedGroupKeys: { [rid]: suggestions } })
    }
    return suggestions.length
  }

  secure(rid: string, expected?: boolean) {
    const required = this.records.get(rid)?.encrypted === true
    if (expected !== undefined && expected !== required) throw modeChanged()
    if (required && !this.keys.has(rid)) throw needKey()
    return required
  }

  canResetRoomKey(rid: string) {
    const record = this.records.get(rid)
    return !!(this.identity && record?.encrypted && record.kid && !this.keys.has(rid) && !this.pending.has(rid))
  }

  async resetRoomKey(rid: string) {
    const identity = this.identity
    const record = this.records.get(rid)
    if (!identity || !record || !this.canResetRoomKey(rid)) throw modeChanged()
    const next = await createSession()
    const e2eKey = await wrapSession(next, identity.publicKey)
    if (identity !== this.identity || record !== this.records.get(rid) || !this.canResetRoomKey(rid)) throw modeChanged()
    // Only reconciliation can promote the key after the server has replaced the subscription.
    await this.api.post('e2e.resetRoomKey', { rid, e2eKeyId: next.kid, e2eKey })
  }

  async setEnabled(room: Room, value: boolean) {
    if (room.type === 'c' || room.type === 'l' || room.federated || room.archived) throw modeChanged()
    if (!this.identity) throw needKey()
    if (room.encrypted === value) return
    const response = await this.api.post('rooms.saveRoomSettings', { rid: room.id, encrypted: value })
    if (response.rid !== room.id || response.success !== true) throw modeChanged()
  }

  async readFile(rid: string, file: Json) {
    if (file.rid && file.rid !== rid) return
    // The uploads API can return the server's internal absolute URL behind a reverse proxy.
    // Use the workspace-relative path and keep the stored (possibly encrypted) filename.
    const path = string(file.path)
    const source = decodeFile({ ...file, url: undefined, path: path.startsWith('/file-upload/') ? path : undefined })
    if (!source || !file.content) return source
    const keys = this.keys.get(rid)
    if (!keys) return
    try {
      const info = await decryptContent(keys.all, file.content)
      if (this.keys.get(rid) !== keys || !info.encryption || !info.hashes) return
      return decodeFile({
        _id: source.id, size: source.size, url: source.url, name: required(info.name), type: required(info.type),
      }, { encryption: info.encryption, hashes: info.hashes })
    } catch { return }
  }

  async seal(rid: string, data: Json) {
    const keys = this.keys.get(rid)
    if (!keys) throw needKey()
    const content = await encryptContent(keys.current, data)
    if (this.keys.get(rid) !== keys) throw needKey()
    return content
  }

  async edit(message: Message, text: string) {
    const keys = this.keys.get(message.rid)
    if (!keys || !message.encrypted || message.system || message.removedFiles || message.author.id !== this.uid) throw needKey()
    const content = await decryptContent(keys.all, message.ciphertext)
    if (this.keys.get(message.rid) !== keys) throw needKey()
    return this.seal(message.rid, { ...content, md: undefined, text: undefined, msg: text })
  }

  async read(message: Message): Promise<Message> {
    const keys = this.keys.get(message.rid)
    if (!keys || !message.encrypted) return message
    try {
      const content = await decryptContent(keys.all, message.ciphertext)
      if (this.keys.get(message.rid) !== keys) return message
      return { ...message, unlocked: true, text: string(content.msg) || string(content.text),
        attachments: availableFiles(content, message.removedFiles), quotes: decodeQuotes(content) }
    } catch { return message }
  }
}
