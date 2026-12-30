import { callStates, type HistoryFilter, type PhoneApi, type PhoneHistory } from '../domain/phone'
import { ClientError } from '../domain/errors'
import { number, object, required, string, time, type Json } from './json'
import { page, pageSize } from './results'
import type { Transport } from './transport'

function decodeCall(row: Json, userId: string): PhoneHistory {
  const { direction } = row
  const state = callStates.find(value => value === row.state)
  const started = time(row.ts)
  if (row.type !== 'media-call' || row.uid !== userId ||
    typeof row.external !== 'boolean' || !started || !state ||
    direction !== 'inbound' && direction !== 'outbound') throw new ClientError('invalid')
  const call: Omit<PhoneHistory, 'caller' | 'external'> = {
    id: required(row._id), started, ended: time(row.endedAt) || undefined, direction,
    state, duration: Math.max(0, Math.round(number(row.duration))),
  }
  if (row.external) return {
    ...call, external: true, extension: string(row.contactExtension),
    caller: string(row.externalContactName) || string(row.contactExtension),
  }
  return {
    ...call, external: false, userId: required(row.contactId), username: string(row.contactUsername),
    caller: string(row.contactName) || string(row.contactUsername), rid: string(row.rid) || undefined, message: string(row.messageId) || undefined,
  }
}

export class PhoneDirectory implements PhoneApi {
  constructor(private readonly api: Pick<Transport, 'get'>, private readonly userId: string) {}

  async log(filter: HistoryFilter, offset: number) {
    const dir = filter.descending ? -1 : 1
    const sort = filter.order === 'contact' ? { contactName: dir, contactUsername: dir, contactExtension: dir, ts: -1 }
      : filter.order === 'ts' ? { ts: dir } : { [filter.order]: dir, ts: -1 }
    const states = new Set(filter.states)
    if (states.has('failed')) states.add('error')
    const data = await this.api.get('call-history.list', {
      count: pageSize, offset, sort: JSON.stringify(sort), direction: filter.direction,
      state: states.size ? [...states] : undefined, filter: filter.query.trim() || undefined,
    })
    return page(data, 'items', row => decodeCall(row, this.userId))
  }

  item(historyId: string) { return this.details({ historyId: required(historyId) }) }

  call(callId: string) { return this.details({ callId: required(callId) }) }

  private async details(filter: { callId: string } | { historyId: string }) {
    const data = await this.api.get('call-history.info', filter)
    const item = object(data.item)
    const record = decodeCall(item, this.userId)
    if ('callId' in filter ? item.callId !== filter.callId : record.id !== filter.historyId) throw new ClientError('invalid')
    const call = object(data.call)
    if (item.callId && call._id === item.callId && record.state === 'prevented') {
      const by = object(call.preventedBy)
      record.preventedBy = string(by.text) || string(by.appName) || undefined
    }
    return record
  }
}
