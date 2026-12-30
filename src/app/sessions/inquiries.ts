import { reactive } from 'vue'
import type { Stream } from '../../domain/model'
import type { SupportApi } from '../../domain/support/service'
import type { Workspace } from './workspace'

export class InquiryQueue {
  readonly state = reactive({ count: 0, revision: 0 })
  private generation = 0
  private api?: SupportApi
  private timer?: ReturnType<typeof setTimeout>
  private next = 0

  constructor(private readonly ws: Workspace) {}

  connect(stream?: Stream) {
    const generation = ++this.generation
    clearTimeout(this.timer)
    this.timer = undefined
    this.api = undefined
    this.state.count = 0
    const { ws } = this
    if (!stream?.inquiries || !ws.server.livechat || !ws.user.roles?.includes('livechat-agent') ||
      !ws.management.allowed('view-l-room') || !ws.client.support) {
      stream?.inquiries?.([])
      return
    }
    void ws.client.support().then(async api => {
      const keys = await api.channels()
      if (generation !== this.generation || ws.closedSession) return
      stream.inquiries?.(keys)
      if (!keys.length) return
      this.api = api
      this.changed()
    }).catch(() => undefined)
  }

  changed() {
    const { api, generation } = this
    if (!api || this.timer) return
    // Several channels can announce the same inquiry. Refresh the authorized queue once per burst.
    this.timer = setTimeout(() => {
      this.timer = undefined
      this.next = Date.now() + 2000
      this.state.revision++
      void api.pending().then(count => {
        if (generation === this.generation) this.state.count = count
      }).catch(() => undefined)
    }, Math.max(250, this.next - Date.now()))
  }
}
