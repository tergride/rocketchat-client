import type { Results } from '../results'

export const week = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const
export interface Shift {
  day: (typeof week)[number]
  start: string
  finish: string
  open: boolean
}
export type Schedule = { id: string; name: string; timezone: string; active: boolean; work: Shift[] }

export function validSchedule(rule: Schedule) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: rule.timezone })
  } catch { return false }
  const clock = /^([01]\d|2[0-3]):[0-5]\d$/
  const days = rule.work.filter(day => day.open)
  return !!rule.id && !!days.length && days.every(day => clock.test(day.start) && clock.test(day.finish) && day.start < day.finish)
}

export const conditionTypes = ['page-url', 'time-on-site', 'chat-opened-by-visitor', 'after-guest-registration'] as const
export type Condition = { name: (typeof conditionTypes)[number]; value: string }
export interface Behavior {
  kind: 'send-message' | 'use-external-service'
  sender: 'queue' | 'custom'
  name: string
  text: string
  target: string
  timeout: number
  fallback: string
}
export interface Trigger {
  id: string
  name: string
  description: string
  enabled: boolean
  runOnce: boolean
  conditions: Condition[]
  actions: Behavior[]
}

export function newBehavior(): Behavior {
  return { kind: 'send-message', sender: 'queue', name: '', text: '', target: '', timeout: 5000, fallback: '' }
}
export function newTrigger(): Trigger {
  return { id: '', name: '', description: '', enabled: false, runOnce: true, conditions: [{ name: 'page-url', value: '' }], actions: [newBehavior()] }
}
export function validService(value: string) {
  try {
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && !url.hash
  } catch { return false }
}
export function validTrigger(rule: Trigger) {
  return !!rule.name.trim() && rule.conditions.length > 0 && rule.actions.length > 0 &&
    rule.conditions.every(item => {
      if (item.name === 'page-url') return !!item.value.trim()
      if (item.name === 'time-on-site') return /^\d+$/.test(item.value) && Number.isSafeInteger(Number(item.value))
      return item.name === 'chat-opened-by-visitor' || item.name === 'after-guest-registration'
    }) &&
    rule.actions.every(item => (item.sender === 'queue' || !!item.name.trim()) &&
      (item.kind === 'send-message' ? !!item.text.trim() : validService(item.target) && Number.isSafeInteger(item.timeout) && item.timeout >= 0))
}

export interface OperationsApi {
  hours(): Promise<Schedule>
  saveHours(rule: Schedule): Promise<void>
  triggers(offset: number): Promise<Results<Trigger>>
  saveTrigger(rule: Trigger): Promise<void>
  removeTrigger(id: string): Promise<void>
}
