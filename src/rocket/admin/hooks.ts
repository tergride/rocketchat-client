import { ClientError } from '../../domain/errors'
import { delays, destinations, hookEvents, usesChannel, validHook, type Hook, type HookApi, type HookRecord, type HookSummary } from '../../domain/admin/hooks'
import { number, object, required, string, strings, time, type Json } from '../json'
import type { Transport } from '../transport'
import { page, pageSize } from './common'

// Responses may contain credentials, request headers and private messages. Keep only diagnostic values.
export function hookDetails(row: Json) {
  let response = row.httpResult
  for (let i = 0; i < 2 && typeof response === 'string' && response.length <= 65536; i++) {
    try { response = JSON.parse(response) } catch { break }
  }
  const metrics = (source: unknown) => {
    const data = object(source)
    const details: Json = {}
    for (const key of ['status', 'statusCode', 'code', 'ok', 'success', 'error', 'method']) {
      const value = data[key]
      if (typeof value === 'boolean' || typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599 ||
          typeof value === 'string' && /^(?:[1-5]\d\d|GET|POST|PUT|PATCH|DELETE|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ERR_BAD_REQUEST|ERR_BAD_RESPONSE|ok|error|failed|success)$/i.test(value)) details[key] = value
    }
    return Object.keys(details).length ? details : '•••'
  }
  const count = (data: unknown) => Array.isArray(data) ? data.length : undefined
  return JSON.stringify({
    event: hookEvents.find(event => event === row.event),
    ranPrepareScript: row.ranPrepareScript === true,
    prepareSentMessage: count(row.prepareSentMessage),
    httpCall: row.httpCallData ? metrics(row.httpCallData) : undefined,
    httpResult: response == null ? undefined : metrics(response),
    httpError: row.httpError ? metrics(row.httpError) : undefined,
    error: row.error ? metrics(row.error) : undefined,
    processSentMessage: count(row.processSentMessage), finished: row.finished === true,
  }, null, 2)
}

function summary(row: Json): HookSummary {
  const type = row.type
  if (type !== 'webhook-incoming' && type !== 'webhook-outgoing') throw new ClientError('invalid')
  return {
    id: required(row._id), name: string(row.name), username: string(row.username),
    kind: type === 'webhook-outgoing' ? 'outgoing' : 'incoming', enabled: row.enabled === true,
  }
}

function hook(row: Json): Hook {
  const common = summary(row)
  const event = hookEvents.find(key => row.event === key)
  if (common.kind === 'outgoing' && !event) throw new ClientError('unsupported')
  return {
    ...common, channel: strings(row.channel).join(', '), overrideDestination: row.overrideDestinationChannelEnabled === true,
    alias: string(row.alias), avatar: string(row.avatar), emoji: string(row.emoji),
    scriptEnabled: row.scriptEnabled === true, script: string(row.script), scriptError: !!row.scriptError,
    event: event ?? 'sendMessage', urls: strings(row.urls).join('\n'), target: string(row.targetRoom), token: string(row.token),
    words: strings(row.triggerWords).join(', '), anywhere: row.triggerWordAnywhere === true, edits: row.runOnEdits === true,
    retry: row.retryFailedCalls === true, retryCount: number(row.retryCount) || 6,
    delay: delays.find(item => row.retryDelay === item) ?? 'powers-of-ten', impersonate: row.impersonateUser === true,
  }
}

export class Hooks implements HookApi {
  constructor(private readonly api: Transport) {}

  async list(name: string, offset: number) {
    return page(await this.api.get('integrations.list', { name: name.trim() || undefined, offset, count: pageSize }), 'integrations', summary)
  }
  async get(id: string) {
    const item = hook(object((await this.api.get('integrations.get', { integrationId: id })).integration))
    if (item.id !== id) throw new ClientError('conflict')
    return item
  }
  async save(item: Hook) {
    if (!validHook(item)) throw new ClientError('invalid')
    const body = {
      type: 'webhook-' + item.kind, integrationId: item.id || undefined, enabled: item.enabled,
      name: item.name.trim(), username: item.username.trim().replace(/^@/, ''), channel: usesChannel(item) ? item.channel.trim() : '',
      scriptEnabled: item.scriptEnabled, scriptEngine: 'isolated-vm', script: item.script,
      alias: item.alias, avatar: item.avatar, emoji: item.emoji,
      ...item.kind === 'incoming' ? { overrideDestinationChannelEnabled: item.overrideDestination } : {
        event: item.event, targetRoom: item.event === 'userCreated' ? item.target.trim() : undefined,
        urls: destinations(item.urls), triggerWords: item.words.split(',').map(word => word.trim()).filter(Boolean),
        token: item.token.trim(), triggerWordAnywhere: item.anywhere, runOnEdits: item.edits, impersonateUser: item.impersonate,
        retryFailedCalls: item.retry, retryCount: item.retryCount, retryDelay: item.delay,
      },
    }
    const result = item.id ? await this.api.update('integrations.update', body) : await this.api.post('integrations.create', body)
    const saved = object(result.integration)
    if (!saved._id || (item.id && saved._id !== item.id)) throw new ClientError('invalid')
  }
  async remove(item: HookSummary) {
    await this.api.post('integrations.remove', { integrationId: item.id, type: 'webhook-' + item.kind })
  }
  async history(id: string, offset: number) {
    const data = await this.api.get('integrations.history', { id, offset, count: pageSize })
    return page<HookRecord>(data, 'history', row => ({
      id: required(row._id), time: time(row._createdAt), step: /^[a-z-]{1,60}$/.test(string(row.step)) ? string(row.step) : '', details: hookDetails(row),
      status: row.error || row.httpError ? 'failed' : row.finished ? 'complete' : 'pending',
    }))
  }
  async clear(id: string) { await this.api.post('integrations.clearHistory', { integrationId: id }) }
  async replay(id: string, historyId: string) { await this.api.post('integrations.replayOutgoing', { integrationId: id, historyId }) }
}
