import type { ComposedFile } from './upload'
import { fileAllowed } from './permissions'
import { attachmentMode, canWrite, draftKey, newId } from './history'
import { sharedMentions } from './mentions'
import type { Client, Message, Outgoing, Room, Server } from './model'
import { ClientError, problem } from './errors'

export interface OutboxStorage {
  enqueue(posts: { item: Outgoing; data?: Blob }[], limitMB: number, draft?: string): Promise<void>
  posts(): Promise<Outgoing[]>
  savePost(post: Outgoing): Promise<void>
  copy(id: string): Promise<Blob | undefined>
  removePost(id: string): Promise<void>
}

export interface Delivery {
  client: Pick<Client, 'send' | 'get' | 'changes' | 'upload' | 'serverTime'>
  disk?: OutboxStorage
  queue: Outgoing[]
  userId: string
  uploading?(rid: string, thread?: string): (() => void) | undefined
  attachmentName(): string
  ready(): boolean
  limits?(): Pick<Server, 'maxFile' | 'maxMessage' | 'readOnly' | 'encryption' | 'messageRules'> & { threads?: boolean }
  refreshLimits?(): Promise<void>
  room(id: string): Room | undefined
  confirmed(message: Message, fromFeed: boolean): void
  failed(error: ClientError): void
  changed(): void
}

interface Compose {
  rid: string
  text: string
  thread?: string
  mirror?: boolean
  files: ComposedFile[]
  maxFile: number
  limitMB: number
}

const unknownResult = 'errors.uncertain'
const retryable = ['offline', 'server', 'rate']

export function outgoingFilename(file: Pick<File, 'name' | 'type'>, fallback: string) {
  if (file.name.trim()) return file.name
  const image = /^image\/(png|jpe?g|gif|webp|bmp|avif)(?:;|$)/i.exec(file.type)?.[1]?.toLowerCase()
  return image ? fallback + '.' + (image === 'jpeg' ? 'jpg' : image) : fallback
}

export class Outbox {
  private active = new Map<string, AbortController>()
  private copies = new Map<string, Blob>()
  private retry = new Map<string, ReturnType<typeof setTimeout>>()
  private stopped = false

  constructor(private readonly io: Delivery) {}

  async restore() {
    const saved = await this.io.disk?.posts() ?? []
    if (this.stopped) return
    for (const post of saved.sort((a, b) => a.created - b.created)) {
      if (post.status === 'sending') post.status = 'waiting'
      if (post.file) post.file.name = outgoingFilename(post.file, this.io.attachmentName())
      post.progress = undefined
      this.io.queue.push(post)
    }
  }

  async enqueue(input: Compose) {
    const text = input.text.trim()
    if (!text && !input.files.length) return
    const room = this.requireWritable(input.rid)
    const last = this.io.queue.at(-1)?.created ?? 0
    const baseTime = Math.max(last + 1, Date.now())
    const policy = this.io.limits?.().encryption
    const mode = attachmentMode(room.encrypted, policy)
    if (input.files.length && mode === 'blocked') throw new ClientError('denied', 'errors.fileEncryption')
    const openFile = room.encrypted && mode === 'plain'
    const shareMentions = room.encrypted && !!sharedMentions(text, policy)
    // mediaConfirm accepts neither tshow nor e2eMentions. Never send a protected caption in the clear.
    const split = text && (openFile || shareMentions || input.thread && input.mirror)
    const parts = !input.files.length || split ? [undefined, ...input.files] : input.files
    const entries = parts.map((file, index) => {
      if (file && !fileAllowed(room, file.type, this.io.limits?.().messageRules)) throw new ClientError('denied', 'chat.filePolicy')
      if (file && (!file.size || input.maxFile > 0 && file.size > input.maxFile)) {
        throw new ClientError('large', file.size ? 'errors.fileSize' : 'errors.emptyFile')
      }
      const description = file?.description?.trim()
      if (description && openFile) throw new ClientError('denied', 'chat.noFileDescription')
      const limit = this.io.limits?.().maxMessage ?? 0
      if (limit > 0 && description && description.length > limit) throw new ClientError('large', 'errors.textLength')
      const item: Outgoing = {
        rid: input.rid, id: newId(), created: baseTime + index, text: index === 0 ? text : '',
        status: 'waiting', attempts: 0, thread: input.thread, mirror: file && input.thread ? false : input.mirror,
        secure: room.encrypted, shareMentions: !file && shareMentions || undefined,
        file: file && { name: outgoingFilename(file, this.io.attachmentName()), size: file.size, type: file.type, description, withoutE2EE: openFile || undefined },
      }
      return { item, data: file }
    })
    if (!this.io.disk && !this.io.ready()) {
      throw new ClientError('storage', 'errors.requireNetwork')
    }
    await this.io.disk?.enqueue(entries, input.limitMB, draftKey(input.rid, input.thread))
    if (this.stopped) return
    for (const entry of entries) {
      if (entry.data && !this.io.disk) this.copies.set(entry.item.id, entry.data)
      this.io.queue.push(entry.item)
    }
    this.io.changed()
    this.pump()
  }

  private requireWritable(rid: string, secure?: boolean) {
    const room = this.io.room(rid)
    if (!room) throw new ClientError('denied', 'errors.roomUnavailable')
    const reason = canWrite(room, this.io.limits?.().readOnly)
    if (reason) throw new ClientError('denied', reason)
    if (secure !== undefined && (secure !== room.encrypted ||
      room.encryptionDisabled && !this.io.limits?.().encryption?.disabledByServer)) {
      throw new ClientError('denied', 'errors.modeChanged')
    }
    return room
  }

  private clearRetry(id: string) {
    clearTimeout(this.retry.get(id))
    this.retry.delete(id)
  }

  async edit(id: string, text: string) {
    const item = this.io.queue.find(entry => entry.id === id)
    if (!item || item.verify || item.file?.withoutE2EE || item.status === 'sending' || !text.trim() && !item.file) return
    const notify = item.secure && !!sharedMentions(text, this.io.limits?.().encryption)
    if (item.file && notify) throw new ClientError('denied', 'errors.separateMention')
    const changed: Outgoing = { ...item, text: text.trim(), shareMentions: notify || undefined }
    await this.io.disk?.savePost(changed)
    item.text = changed.text
    item.shareMentions = changed.shareMentions
  }

  async cancel(id: string) {
    const item = this.io.queue.find(entry => entry.id === id)
    if (!item) return
    this.clearRetry(id)
    this.active.get(id)?.abort()
    await this.io.disk?.removePost(id)
    this.forget(id)
    this.pump()
  }

  private forget(id: string) {
    this.copies.delete(id)
    const index = this.io.queue.findIndex(entry => entry.id === id)
    if (index >= 0) this.io.queue.splice(index, 1)
    this.io.changed()
  }

  private async complete(id: string, message: Message, fromFeed: boolean) {
    // REST and DDP can race. Retire the pending row in the same render as the server copy.
    this.clearRetry(id)
    this.forget(id)
    this.io.confirmed(message, fromFeed)
    try { await this.io.disk?.removePost(id) }
    catch (error) { this.io.failed(problem(error)) }
  }

  async retryNow(id: string) {
    const item = this.io.queue.find(entry => entry.id === id)
    if (!item || item.status === 'sending') return
    this.clearRetry(id)
    item.status = 'waiting'
    item.attempts = 0
    item.reason = undefined
    await this.io.disk?.savePost(item)
    this.pump()
  }

  async acknowledge(message: Message) {
    if (message.author.id !== this.io.userId) return
    const match = this.io.queue.find(post => post.rid === message.rid && (
      post.file ? post.file.uploadedId && message.attachments.some(a => a.id === post.file?.uploadedId) : post.id === message.id
    ))
    if (match) {
      this.active.get(match.id)?.abort()
      await this.complete(match.id, message, true)
      this.pump()
    }
  }

  pump() {
    if (!this.io.ready() || this.stopped || this.io.limits?.().readOnly) return
    const rooms = new Set<string>()
    for (const item of this.io.queue) {
      if (rooms.has(item.rid)) continue
      rooms.add(item.rid)
      if (this.active.size >= 3 || this.active.has(item.id) || this.retry.has(item.id) || item.status !== 'waiting') continue
      const current = this.io.room(item.rid)
      if (item.secure && current?.encrypted && current.keyState !== 'ready') continue
      const controller = new AbortController()
      this.active.set(item.id, controller)
      void this.deliver(item, controller.signal).catch(error => {
        item.status = item.verify ? 'uncertain' : 'failed'
        item.reason = problem(error).key
        this.io.failed(problem(error))
      }).finally(() => {
        this.active.delete(item.id)
        this.pump()
      })
    }
  }

  private async verify(item: Outgoing) {
    if (item.file) {
      const current = this.io.client.serverTime?.() ?? Date.now()
      const since = Math.min(item.submittedAt ?? item.created, current) - 300000
      const changes = await this.io.client.changes(item.rid, Math.max(1, since))
      const found = changes.updated.find(message => message.author.id === this.io.userId
        && message.rid === item.rid && message.attachments.some(a => a.id === item.file?.uploadedId))
      if (found) return found
      throw new ClientError('invalid', unknownResult)
    }
    try {
      const result = await this.io.client.get(item.id)
      if (result.rid !== item.rid || result.author.id !== this.io.userId || result.id !== item.id) throw new ClientError('conflict')
      return result
    } catch (error) {
      if (problem(error).reason !== 'missing') throw error
      item.verify = false
    }
  }

  private async checkThread(rid: string, root: string) {
    if (this.io.limits?.().threads === false) throw new ClientError('denied', 'errors.threadsDisabled')
    // Rocket.Chat can accept a stale tmid even after the original message has been deleted.
    try {
      const source = await this.io.client.get(root)
      if (source.id === root && source.rid === rid && !source.thread && !source.system) return
    } catch (error) {
      if (!['denied', 'missing'].includes(problem(error).reason)) throw error
    }
    throw new ClientError('denied', 'errors.threadMissing')
  }

  private async deliver(item: Outgoing, signal: AbortSignal) {
    item.status = 'sending'
    item.reason = undefined
    let submitted = false
    try {
      const room = this.requireWritable(item.rid, item.secure)
      let message = item.verify ? await this.verify(item) : undefined
      signal.throwIfAborted()
      if (!message) {
        // A stored choice can only narrow what the current workspace allows in the clear.
        if (room.encryptionDisabled || item.file?.withoutE2EE || item.shareMentions) {
          await this.io.refreshLimits?.()
          signal.throwIfAborted()
          this.requireWritable(item.rid, item.secure)
        }
        const limits = this.io.limits?.()
        if (item.file && !fileAllowed(room, item.file.type, limits?.messageRules)) throw new ClientError('denied', 'chat.filePolicy')
        if (limits && (limits.maxFile > 0 && (item.file?.size ?? 0) > limits.maxFile ||
          limits.maxMessage > 0 && Math.max(item.text.length, item.file?.description?.length ?? 0) > limits.maxMessage)) {
          throw new ClientError('large', 'errors.serverLimit')
        }
        if (item.thread) {
          await this.checkThread(item.rid, item.thread)
          signal.throwIfAborted()
        }
        if (item.file && !item.file.uploadedId) {
          const data = await this.io.disk?.copy(item.id) ?? this.copies.get(item.id)
          signal.throwIfAborted()
          if (!data) throw new ClientError('storage', 'errors.copyMissing')
          this.requireWritable(item.rid, item.secure)
          item.progress = 0
          const done = this.io.uploading?.(item.rid, item.thread)
          try {
            item.file.uploadedId = await this.io.client.upload(item, data, percent => { item.progress = percent }, signal)
          } finally {
            done?.()
          }
          item.progress = 100
          signal.throwIfAborted()
          if (item.thread) {
            await this.checkThread(item.rid, item.thread)
            signal.throwIfAborted()
          }
        }
        this.requireWritable(item.rid, item.secure)
        if (!this.io.ready()) throw new ClientError('offline')
        // Persist the uncertainty before the POST. A crash may happen after the server commits it.
        item.submittedAt = this.io.client.serverTime?.() ?? Date.now()
        item.verify = true
        await this.io.disk?.savePost(item)
        signal.throwIfAborted()
        submitted = true
        message = await this.io.client.send(item)
      }
      if (signal.aborted || this.stopped) return
      await this.complete(item.id, message, false)
    } catch (error) {
      if (signal.aborted || this.stopped) return
      const failure = problem(error)
      if (submitted && ['denied', 'expired', 'rate', 'missing', 'large', 'unsupported'].includes(failure.reason)) item.verify = false
      if (submitted && item.file && failure.reason === 'missing-upload') {
        item.verify = false
        delete item.file.uploadedId
        delete item.file.url
        delete item.file.encryption
      }
      item.attempts++
      item.reason = failure.key
      item.progress = undefined
      if (failure.reason === 'expired') {
        item.status = 'waiting'
      } else if (retryable.includes(failure.reason) && item.attempts < 5) {
        item.status = 'waiting'
        const wait = failure.retryMs ?? Math.min(30000, 1500 * 2 ** (item.attempts - 1))
        this.retry.set(item.id, setTimeout(() => { this.retry.delete(item.id); this.pump() }, wait))
      } else {
        item.status = item.verify ? 'uncertain' : 'failed'
        if (item.verify) item.reason = unknownResult
      }
      this.io.failed(failure)
      await this.io.disk?.savePost(item)
    }
  }

  stop() {
    this.stopped = true
    for (const controller of this.active.values()) controller.abort()
    for (const timer of this.retry.values()) clearTimeout(timer)
    this.retry.clear()
    this.copies.clear()
  }
}
