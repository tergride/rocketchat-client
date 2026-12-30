import type { AssetLoad } from '../../domain/model'
import { ClientError } from '../../domain/errors'

export class AttachmentTransfer {
  private readonly controller = new AbortController()
  private readonly subscribers = new Set<(received: number) => void>()
  private readonly result: Promise<Blob>
  private received = 0

  constructor(read: (load: AssetLoad) => Promise<Blob>, private readonly release: () => void) {
    this.result = read({
      signal: this.controller.signal,
      progress: received => {
        this.received = received
        for (const progress of this.subscribers) progress(received)
      },
    }).finally(release)
  }

  cancel() {
    this.release()
    this.controller.abort()
  }

  join(limit: number, load?: AssetLoad): Promise<Blob> {
    return new Promise((resolve, reject) => {
      const notify = (received: number) => load?.progress?.(received)
      const detach = () => {
        this.subscribers.delete(notify)
        load?.signal.removeEventListener('abort', cancel)
        this.controller.signal.removeEventListener('abort', cancel)
      }
      const cancel = () => {
        detach()
        reject(new ClientError('cancel'))
        if (!this.subscribers.size && !this.controller.signal.aborted) this.cancel()
      }
      this.subscribers.add(notify)
      this.controller.signal.addEventListener('abort', cancel, { once: true })
      load?.signal.addEventListener('abort', cancel, { once: true })
      this.result.then(data => {
        detach()
        if (data.size > limit) reject(new ClientError('large'))
        else resolve(data)
      }, issue => { detach(); reject(issue) })
      if (load?.signal.aborted || this.controller.signal.aborted) cancel()
      else if (this.received) notify(this.received)
    })
  }
}
