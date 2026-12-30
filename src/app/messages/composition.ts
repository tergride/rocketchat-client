import type { OpenTarget } from '../../domain/commands'
import type { ComposedFile } from '../../domain/upload'
import type { Point } from '../../domain/location'
import { canWrite, draftKey, mirrorReply } from '../../domain/history'
import { ClientError } from '../../domain/errors'
import type { Draft } from '../../domain/model'
import type { Preferences } from '../../domain/settings'
import type { Workspace } from '../sessions/workspace'

type Session = Pick<Workspace, 'state' | 'identity' | 'root' | 'settings' | 'disk' | 'server' | 'online' | 'outbox' | 'error' |
  'usingPlain' | 'client' | 'room' | 'feeds' | 'closedSession' | 'refreshPolicy' | 'management' | 'findRoom' | 'refreshRooms' | 'openRoom' | 'activity'>

export class Composition {
  private catalogue?: Promise<string[]>

  constructor(
    private readonly session: Session,
    private readonly preferences: Preferences,
  ) {}

  draft(thread?: string) {
    return this.session.state.drafts.get(draftKey(this.session.state.current, thread))
  }

  mirror(thread?: string) {
    const { state, root, identity, feeds } = this.session
    const hasReplies = !!root?.replies || !!thread && (state.queue.some(item => item.rid === state.current && item.thread === thread) ||
      feeds.get(state.current).some(item => item.thread === thread))
    return mirrorReply(identity.preference, hasReplies ? 1 : 0)
  }

  async commands() {
    const { client, online, room } = this.session
    if (!client.commands || !online || room?.encrypted) return []
    this.catalogue ??= client.commands().catch(() => {
      this.catalogue = undefined
      return []
    })
    return this.catalogue
  }

  async open(target: OpenTarget, thread: string | undefined, active: () => boolean) {
    const { state, client, management, room, online } = this.session
    if (!room || this.session.closedSession || !active()) return
    const draft = this.draft(thread)
    const current = () => !this.session.closedSession && active() && state.current === room.id && draft === this.draft(thread)
    let rid: string
    if ('username' in target) {
      if (!online) throw new ClientError('offline')
      if (!management.allowed('create-d', undefined, true)) throw new ClientError('denied')
      rid = await client.direct(target.username)
      if (!current()) return
      if (!this.session.findRoom(rid)) await this.session.refreshRooms()
    } else rid = target.rid
    if (!current()) return
    if (!this.session.findRoom(rid)) throw new ClientError('denied', 'errors.roomDenied')
    this.updateDraft({ text: '' }, thread)
    await this.session.openRoom(rid)
    return true
  }

  async execute(name: string, params: string, thread?: string) {
    const { state, client, room, online } = this.session
    if (!online) throw new ClientError('offline')
    if (!room || room.encrypted || !client.runCommand) throw new ClientError('denied')
    const key = draftKey(room.id, thread)
    const draft = state.drafts.get(key)
    await client.runCommand(room.id, name, params, thread)
    if (this.session.closedSession || state.drafts.get(key) !== draft) return
    state.drafts.delete(key)
    this.session.activity.typing(room.id, false, thread)
    await this.session.disk?.saveDraft(key, undefined).catch(error => this.session.error(error))
  }

  async addReply(rid: string, original: { id: string; rid: string }) {
    const key = draftKey(rid)
    const previous = this.session.state.drafts.get(key)
    const quoteIds = previous?.quoteIds ?? (previous?.replyTo ? [previous.replyTo] : [])
    if (quoteIds.includes(original.id)) return
    if (quoteIds.length >= 10) throw new ClientError('invalid', 'chat.quoteLimit')
    const draft: Draft = { text: '', ...previous, quoteIds: [...quoteIds, original.id],
      quoteRooms: [...previous?.quoteRooms ?? [], { id: original.id, rid: original.rid }] }
    this.session.state.drafts.set(key, draft)
    await this.session.disk?.saveDraft(key, draft)
  }

  updateDraft(draft: Draft, thread?: string) {
    const key = draftKey(this.session.state.current, thread)
    const changed = (this.session.state.drafts.get(key)?.text ?? '') !== draft.text
    const value = draft.text || draft.replyTo || draft.quoteIds?.length || draft.mirror !== undefined ? { ...draft } : undefined
    if (value) this.session.state.drafts.set(key, value)
    else this.session.state.drafts.delete(key)
    void this.session.disk?.saveDraft(key, value).catch(e => this.session.error(e))
    if (changed) this.session.activity.typing(this.session.state.current, !!draft.text.trim(), thread)
  }

  async sharePoint(rid: string, value: Point, thread?: string) {
    const { client, room, online, server } = this.session
    if (!room || room.id !== rid || !online || this.session.closedSession || room.encrypted || room.federated ||
      !server.shareLocation || !client.sendPoint || canWrite(room, server.readOnly)) throw new ClientError('denied')
    const message = await client.sendPoint(rid, value, thread)
    if (!this.session.closedSession) await this.session.feeds.apply(rid, { updated: [message], deleted: [] })
  }

  async send(text: string, files: ComposedFile[], thread?: string, mirror?: boolean) {
    if (this.session.server.maxMessage > 0 && text.length > this.session.server.maxMessage) throw new ClientError('large', 'errors.textLength')
    const rid = this.session.state.current
    if (this.session.usingPlain) {
      const consent = this.session.state.plainConsent
      const active = () => !!consent && this.session.state.plainConsent === consent &&
        this.session.usingPlain && this.session.state.current === rid
      if (files.length || !text.trim() || !this.session.client.sendPlain) throw new ClientError('denied')
      const draft = this.session.state.drafts.get(draftKey(rid, thread))
      const message = await this.session.client.sendPlain(rid, text.trim(), active, thread, mirror).catch(async error => {
        if (error instanceof ClientError && error.key === 'errors.changedBeforeSend' && active()) {
          this.session.state.plainConsent = undefined
          await this.session.refreshPolicy()
        }
        throw error
      })
      if (this.session.closedSession) return
      await this.session.feeds.apply(rid, { updated: [message], deleted: [] })
      if (this.session.state.drafts.get(draftKey(rid, thread)) !== draft) return
      await this.session.disk?.saveDraft(draftKey(rid, thread), undefined)
    } else {
      await this.session.outbox.enqueue({ rid, text, files, thread, mirror, maxFile: this.session.server.maxFile, limitMB: this.preferences.outboxMB })
    }
    this.session.state.drafts.delete(draftKey(rid, thread))
    this.session.activity.typing(rid, false, thread)
  }
}
