import type { ChatPreferences } from '../../domain/chat-preferences'

export class IdlePresence {
  private timer?: ReturnType<typeof setTimeout>
  private last = Date.now()
  private away = false
  private connected = false

  constructor(private readonly preferences: () => ChatPreferences, private readonly report: (away: boolean) => void) {}

  connection(connected: boolean) {
    this.connected = connected
    if (!connected) this.away = false
    this.schedule()
  }

  activity() {
    this.last = Date.now()
    if (this.away) this.schedule()
  }

  schedule() {
    clearTimeout(this.timer)
    if (!this.connected) return
    const { enableAutoAway, idleTimeLimit } = this.preferences()
    const remaining = this.last + idleTimeLimit * 1000 - Date.now()
    const away = enableAutoAway && remaining <= 0
    if (away !== this.away) {
      this.away = away
      this.report(away)
    }
    if (enableAutoAway && !away) this.timer = setTimeout(() => this.schedule(), remaining)
  }
}
