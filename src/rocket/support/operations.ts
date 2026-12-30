import { ClientError } from '../../domain/errors'
import { conditionTypes, validSchedule, validTrigger, week, type OperationsApi, type Schedule, type Trigger } from '../../domain/support/operations'
import { number, object, required, rows, string, type Json } from '../json'
import { page, pageSize, segment } from '../results'
import type { Transport } from '../transport'

export function trigger(row: Json): Trigger {
  return {
    id: required(row._id), name: required(row.name), description: string(row.description), enabled: row.enabled === true,
    runOnce: row.runOnce === true,
    conditions: rows(row.conditions).map(item => {
      const name = conditionTypes.find(name => name === item.name)
      if (!name) throw new ClientError('unsupported')
      return { name, value: string(item.value) }
    }),
    actions: rows(row.actions).map(item => {
      const data = object(item.params)
      if (item.name !== 'send-message' && item.name !== 'use-external-service') throw new ClientError('unsupported')
      return {
        kind: item.name, sender: data.sender === 'custom' ? 'custom' : 'queue', name: string(data.name), text: string(data.msg),
        target: string(data.serviceUrl), timeout: data.serviceTimeout == null ? 5000 : number(data.serviceTimeout), fallback: string(data.serviceFallbackMessage),
      }
    }),
  }
}

export function triggerBody(rule: Trigger) {
  if (!validTrigger(rule)) throw new ClientError('invalid')
  return {
    _id: rule.id || undefined, name: rule.name.trim(), description: rule.description,
    enabled: rule.enabled, runOnce: rule.runOnce,
    conditions: rule.conditions.map(({ name, value }) => ({
      name, value: name === 'time-on-site' || name === 'page-url' ? value : '',
    })),
    actions: rule.actions.map(action => ({
      name: action.kind, params: {
        sender: action.sender, name: action.sender === 'custom' ? action.name.trim() : undefined,
        ...action.kind === 'send-message' ? { msg: action.text } : {
          serviceUrl: action.target.trim(), serviceTimeout: action.timeout, serviceFallbackMessage: action.fallback,
        },
      },
    })),
  }
}

export class Operations implements OperationsApi {
  constructor(private readonly api: Transport) {}

  async hours(): Promise<Schedule> {
    const data = object((await this.api.get('livechat/business-hour', { type: 'default' })).businessHour)
    if (data.type !== 'default') throw new ClientError('unsupported')
    const hours = rows(data.workHours)
    if (new Set(hours.map(item => item.day)).size !== hours.length || hours.some(item => !week.some(day => day === item.day))) {
      throw new ClientError('unsupported')
    }
    return {
      id: required(data._id), name: string(data.name), timezone: required(object(data.timezone).name),
      active: data.active === true,
      work: week.map(day => {
        const match = hours.find(item => item.day === day)
        return {
          day, open: match?.open === true, start: string(object(match?.start).time) || '08:00',
          finish: string(object(match?.finish).time) || '18:00',
        }
      }),
    }
  }

  async saveHours(rule: Schedule) {
    if (!validSchedule(rule)) throw new ClientError('invalid')
    const workHours = rule.work.filter(item => item.open)
    await this.api.post('livechat/business-hours.save', {
      _id: rule.id, name: rule.name, active: rule.active, type: 'default', timezone: rule.timezone,
      timezoneName: rule.timezone, daysOpen: workHours.map(item => item.day), workHours, departmentsToApplyBusinessHour: '',
    })
  }
  async triggers(offset: number) {
    return page(await this.api.get('livechat/triggers', { offset, count: pageSize }), 'triggers', trigger)
  }
  async saveTrigger(rule: Trigger) {
    await this.api.post('livechat/triggers', triggerBody(rule))
  }
  async removeTrigger(id: string) { await this.api.remove('livechat/triggers/' + segment(id)) }
}
