import type { Results } from './results'

export const callStates = ['ended', 'not-answered', 'failed', 'error', 'transferred', 'prevented'] as const
export type CallState = typeof callStates[number]
export type CallDirection = 'inbound' | 'outbound'
export type PhoneHistory = {
  id: string
  started: number
  ended?: number
  preventedBy?: string
  duration: number
  state: CallState
  direction: CallDirection
  caller: string
} & (
  { external: true; extension: string } |
  { external: false; userId: string; username: string; rid?: string; message?: string }
)

export type HistoryFilter = {
  query: string
  direction?: CallDirection
  states: CallState[]
  order: 'contact' | 'state' | 'direction' | 'ts'
  descending: boolean
}

export interface PhoneApi {
  log(filter: HistoryFilter, offset: number): Promise<Results<PhoneHistory>>
  item(historyId: string): Promise<PhoneHistory>
  call(callId: string): Promise<PhoneHistory>
}
