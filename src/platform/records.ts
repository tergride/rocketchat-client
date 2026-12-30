import { invoke, isTauri } from '@tauri-apps/api/core'
import { android } from './device'

export interface RecordFilter {
  account?: string
  kind?: string
  group?: string
  history?: boolean
  before?: { id: string; time: number }
  after?: string
}

export interface RecordChunk {
  id: string
  part: number
  data: string
  header?: string
  parts?: number
  meta?: object
}

export type RecordRequest =
  | { op: 'open' | 'space' | 'cleaned' }
  | { op: 'begin' | 'abort'; token: string }
  | { op: 'list'; limit: number } & RecordFilter
  | { op: 'read'; ids: string[]; part: number }
  | { op: 'write' | 'batch'; token: string; remove: string[]; rows: RecordChunk[] }
  | { op: 'commit'; token: string; migrate: boolean; count: number }

export const nativeRecords = android && isTauri()

export async function records<T>(command: RecordRequest): Promise<T> {
  const response = await invoke<string>('device_records', { request: JSON.stringify(command) })
  return JSON.parse(response) as T
}
