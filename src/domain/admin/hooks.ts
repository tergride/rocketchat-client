import type { AdminPage } from './console'

export const hookEvents = ['sendMessage', 'fileUploaded', 'roomArchived', 'roomCreated', 'roomJoined', 'roomLeft', 'userCreated'] as const
export type HookEvent = typeof hookEvents[number]
export const delays = ['powers-of-ten', 'powers-of-two', 'increments-of-two'] as const
export type HookKind = 'incoming' | 'outgoing'
export type HookSummary = { id: string; name: string; kind: HookKind; username: string; enabled: boolean }

export interface Hook extends HookSummary {
  channel: string
  overrideDestination: boolean
  target: string
  alias: string
  avatar: string
  emoji: string
  scriptEnabled: boolean
  script: string
  scriptError: boolean
  event: HookEvent
  urls: string
  words: string
  anywhere: boolean
  token: string
  retry: boolean
  retryCount: number
  delay: typeof delays[number]
  edits: boolean
  impersonate: boolean
}
export type HookRecord = { details: string; id: string; time: number; step: string; status: 'failed' | 'complete' | 'pending' }

export function newHook(kind: HookKind, username: string): Hook {
  return {
    id: '', name: '', kind, username, enabled: false, channel: '', overrideDestination: false,
    target: '', alias: '', avatar: '', emoji: '', scriptEnabled: false, script: '', scriptError: false,
    event: 'sendMessage', urls: '', words: '', anywhere: false,
    token: kind === 'outgoing' ? crypto.randomUUID().replaceAll('-', '') : '',
    retry: true, retryCount: 6, delay: 'powers-of-ten', edits: true, impersonate: false,
  }
}

export function usesChannel(item: Hook) {
  return item.kind === 'incoming' || !['roomArchived', 'roomCreated', 'userCreated'].includes(item.event)
}
export function destinations(urls: string) {
  return urls.split('\n').map(line => line.trim()).filter(Boolean)
}
export function validHook(item: Hook) {
  if (!item.name.trim() || !item.username.trim() || (item.scriptEnabled && !item.script.trim())) return false
  if (usesChannel(item) && !item.channel.trim()) return false
  if (item.kind === 'incoming') return true
  const urls = destinations(item.urls)
  return !!item.token.trim() && (item.event !== 'userCreated' || !!item.target.trim()) && urls.length > 0 && urls.every(raw => {
    try {
      const url = new URL(raw)
      return /^https?:$/.test(url.protocol) && !url.username && !url.password
    } catch { return false }
  })
}

export interface HookApi {
  list(query: string, offset: number): Promise<AdminPage<HookSummary>>
  get(id: string): Promise<Hook>
  save(item: Hook): Promise<void>
  remove(item: HookSummary): Promise<void>
  history(id: string, offset: number): Promise<AdminPage<HookRecord>>
  clear(id: string): Promise<void>
  replay(id: string, historyId: string): Promise<void>
}
