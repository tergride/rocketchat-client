import type { Setting, Value } from '../../domain/admin/settings'
import { appearanceKeys, endpointOrigin, eventNames, type Changes, type Delivery, type Events,
  type EventName, type WidgetApi, type WidgetSetting } from '../../domain/support/widget'
import { ClientError } from '../../domain/errors'
import { number, rows, string, type Json } from '../json'
import { settings } from '../admin/settings'
import type { Transport } from '../transport'

const flags: Record<EventName, string> = {
  Start: 'start', Close: 'close', ChatTaken: 'chat_taken', ChatQueued: 'chat_queued', Forward: 'forward',
  OfflineMsg: 'offline_msg', VisitorMessage: 'visitor_message', AgentMessage: 'agent_message',
}

export function deliverySettings(input: unknown): Delivery {
  const entries = rows(input)
  const values = new Map(entries.map(row => [string(row._id), row.value]))
  const events: Events = {}
  for (const name of eventNames) {
    const flag = values.get('Livechat_webhook_on_' + flags[name])
    if (typeof flag === 'boolean') events[name] = flag
  }
  const address = string(values.get('Livechat_webhookUrl')).trim()
  const revision = entries.map(row => string(row._id) + '=' + string(row._updatedAt)).sort().join(';')
  return {
    revision, configured: !!address, origin: endpointOrigin(address),
    secret: !!string(values.get('Livechat_secret_token')), events, timeout: number(values.get('Livechat_http_timeout')),
  }
}

export function deliveryChanges(initial: Delivery, next: Changes) {
  const data: Json = {}
  if (next.url !== undefined) {
    if (initial.secret || next.url && !endpointOrigin(next.url)) throw new ClientError('invalid', 'support.webhookInvalid')
    data.LivechatWebhookUrl = next.url.trim()
  }
  if (next.token !== undefined) data.LivechatSecretToken = next.token.trim()
  if (!Number.isSafeInteger(next.timeout) || next.timeout < 0) throw new ClientError('invalid')
  if (next.timeout !== initial.timeout) data.LivechatHttpTimeout = next.timeout
  for (const name of eventNames) {
    if (typeof initial.events[name] === 'boolean' && typeof next.events[name] === 'boolean' && initial.events[name] !== next.events[name]) {
      data['LivechatWebhookOn' + name] = next.events[name]
    }
  }
  return data
}

export class Widget implements WidgetApi {
  constructor(private readonly api: Transport) {}
  async appearance() {
    const data = await this.api.get('livechat/appearance')
    return settings([...rows(data.appearance), { _id: 'Livechat_enabled', value: true }])
      .filter((row): row is WidgetSetting => appearanceKeys.some(id => row.id === id))
      .sort((a, b) => appearanceKeys.indexOf(a.id) - appearanceKeys.indexOf(b.id))
  }
  async save(item: Setting, next: Value) {
    if (item.blocked || !appearanceKeys.some(id => id === item.id)) throw new ClientError('denied')
    await this.api.postArray('livechat/appearance', [{ _id: item.id, value: next }])
  }

  async delivery() {
    return deliverySettings((await this.api.get('livechat/integrations.settings')).settings)
  }
  private async check(initial: Delivery) {
    const current = await this.delivery()
    if (current.revision !== initial.revision || current.origin !== initial.origin || current.secret !== initial.secret ||
      current.configured !== initial.configured) throw new ClientError('conflict', 'support.webhookStale')
  }
  async change(initial: Delivery, next: Changes) {
    const data = deliveryChanges(initial, next)
    if (!Object.keys(data).length) return
    await this.check(initial)
    await this.api.post('omnichannel/integrations', data)
  }
  async test(initial: Delivery) {
    if (!initial.origin) throw new ClientError('invalid')
    await this.check(initial)
    await this.api.post('livechat/webhook.test')
  }
}
