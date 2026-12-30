import type { MediaKind } from '../domain/model'
import { MB, day, type Preferences } from '../domain/settings'
import { ClientError } from '../domain/errors'

export type EntryKind = 'rooms' | 'message' | 'sync' | 'draft' | 'post' | 'copy' | 'media' | 'emoji' | 'notice'
export interface Metadata {
  id: string
  account: string
  group: string
  kind: EntryKind
  media?: MediaKind
  rid?: string
  bytes: number
  viewed: number
  time: number
}
export interface Usage {
  account: string
  history: number
  media: number
  byType: Record<MediaKind, number>
  outbox: number
}

export function summarize(entries: Metadata[]) {
  const result = new Map<string, Usage>()
  for (const meta of entries) {
    const account = meta.account
    const used = result.get(account) ?? {
      account, history: 0, media: 0, outbox: 0,
      byType: { thumbnail: 0, image: 0, audio: 0, video: 0, document: 0 },
    }
    if (meta.kind === 'message' || meta.kind === 'emoji') used.history += meta.bytes
    if (meta.kind === 'media' && meta.media) {
      used.media += meta.bytes
      used.byType[meta.media] += meta.bytes
    }
    if (meta.kind === 'copy') used.outbox += meta.bytes
    result.set(account, used)
  }
  return [...result.values()]
}

export function eviction(entries: Metadata[], limits: Preferences, now: number): string[] {
  const result: string[] = []
  const viewed = new Map<string, number>()
  const roomKey = (row: Metadata) => JSON.stringify([row.account, row.rid])
  for (const row of entries) if (row.kind === 'sync' && row.rid) viewed.set(roomKey(row), row.viewed)
  for (const kind of ['message', 'media'] as const) {
    const max = (kind === 'message' ? limits.historyMB : limits.mediaMB) * MB
    const days = kind === 'message' ? limits.historyDays : limits.mediaDays
    const candidates = entries.filter(row => row.kind === kind)
      .map(row => kind === 'message' ? { ...row, viewed: viewed.get(roomKey(row)) ?? row.viewed } : row)
      .sort((a, b) => a.viewed - b.viewed || a.time - b.time)
    let bytes = candidates.reduce((sum, item) => sum + item.bytes, 0)
    for (const row of candidates) {
      if (!(max > 0 && bytes > max || days > 0 && now - row.viewed >= days * day)) break
      result.push(row.id)
      bytes -= row.bytes
    }
  }
  return result
}

export function checkSpace(size: number, used: number, limitMB: number, free?: number) {
  if (limitMB && used + size > limitMB * MB) {
    throw new ClientError('storage', 'errors.queueLimit')
  }
  if (free !== undefined && size > free) throw new ClientError('storage', 'errors.diskFull')
}
