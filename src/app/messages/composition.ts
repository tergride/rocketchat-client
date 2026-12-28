import { draftKey, mirrorReply } from '../../domain/history'
import { ClientError } from '../../domain/errors'
import type { Draft, Stream } from '../../domain/model'
import type { Preferences } from '../../domain/settings'
import type { Workspace } from '../sessions/workspace'

type Session = Pick<Workspace, 'state' | 'identity' | 'root' | 'settings' | 'disk' | 'server' | 'online' | 'outbox' | 'error'>

export class Composition {
  private readonly lastActivity = new Map<string, number>()

  constructor(
    private readonly session: Session,
    private readonly preferences: Preferences,
    private readonly stream: () => Stream | undefined,
  ) {}

  draft(thread?: string) {
    return this.session.state.drafts.get(draftKey(this.session.state.current, thread))
  }

  mirror() {
    return mirrorReply(this.session.identity.preference, this.session.root?.replies ?? 0)
  }

  updateDraft(draft: Draft, thread?: string) {
    const key = draftKey(this.session.state.current, thread)
    const value = draft.text || draft.replyTo || draft.mirror !== undefined ? { ...draft } : undefined
    if (value) this.session.state.drafts.set(key, value)
    else this.session.state.drafts.delete(key)
    void this.session.disk?.saveDraft(key, value).catch(e => this.session.error(e))
    const last = this.lastActivity.get(key) ?? 0
    if (this.session.settings.sendTyping && this.session.online && (Date.now() - last > 2000 || !draft.text)) {
      this.stream()?.typing(this.session.state.current, !!draft.text, thread)
      this.lastActivity.set(key, Date.now())
    }
  }

  async send(text: string, files: File[], thread?: string, mirror?: boolean) {
    if (this.session.server.maxMessage > 0 && text.length > this.session.server.maxMessage) throw new ClientError('large', 'errors.textLength')
    const rid = this.session.state.current
    await this.session.outbox.enqueue({ rid, text, files, thread, mirror, maxFile: this.session.server.maxFile, limitMB: this.preferences.outboxMB })
    this.session.state.drafts.delete(draftKey(rid, thread))
    this.stream()?.typing(rid, false, thread)
  }
}
