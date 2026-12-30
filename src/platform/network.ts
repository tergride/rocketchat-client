import { Channel, invoke } from '@tauri-apps/api/core'
import type { AssetLoad, Auth } from '../domain/model'
import { ClientError } from '../domain/errors'
import { encode64 } from '../domain/base64'
import { android } from './device'

export interface RetryHeaders {
  date?: string | null
  retryAfter?: string | null
  rateLimitReset?: string | null
  rateLimitRemaining?: string | null
}

export interface Reply extends RetryHeaders {
  status: number
  data: unknown
}

export interface Call {
  server: string
  path: string
  auth?: Auth
}

export function nativeRequest(call: Call, method: 'GET' | 'POST' | 'PUT' | 'DELETE', body?: Record<string, unknown> | Record<string, unknown>[], twoFactor?: { method: string; code: string }) {
  return invoke<Reply>('api_request', { call, method, body, twoFactor })
}

export function saveNativeAsset(call: Call, limit: number, name: string) {
  return invoke<boolean>('save_asset', { call, limit, name })
}

export async function nativeAsset(call: Call, limit: number, load?: AssetLoad) {
  load?.signal.throwIfAborted()
  const id = load ? crypto.randomUUID() : undefined
  const chunks = new Channel<ArrayBuffer | number[]>()
  const parts: ArrayBuffer[] = []
  let done!: () => void
  let started = !id
  let received = 0
  let closed = false
  const completed = new Promise<void>(resolve => { done = resolve })
  const cancel = () => {
    parts.length = 0
    done()
    if (started && id) void invoke('cancel_asset_request', { id }).catch(() => undefined)
  }
  chunks.onmessage = part => {
    if (closed) return
    const bytes = Array.isArray(part) ? Uint8Array.from(part).buffer : part
    if (!started) {
      // Registration is acknowledged before the request. An early cancel must follow it.
      started = true
      if (load?.signal.aborted) cancel()
      return
    }
    if (!bytes.byteLength) done()
    else if (!load?.signal.aborted) {
      parts.push(bytes)
      received += bytes.byteLength
      load?.progress?.(received)
    }
  }
  load?.signal.addEventListener('abort', cancel, { once: true })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const type = await invoke<string>('asset_request', { id, call, limit, chunks })
    await Promise.race([completed, new Promise<void>((_, reject) => {
      timer = setTimeout(() => reject(new ClientError('offline')), 10000)
    })])
    load?.signal.throwIfAborted()
    return new Blob(parts, { type })
  } finally {
    closed = true
    load?.signal.removeEventListener('abort', cancel)
    clearTimeout(timer)
  }
}

export type ResourceFields = { _id?: string; name: string; aliases?: string }

export async function nativeUpload(call: Call, file: Blob, name: string, progress: (percent: number) => void, signal: AbortSignal, content?: string, fields?: ResourceFields, avatarUserId?: string) {
  const id = crypto.randomUUID()
  const mime = file.type || 'application/octet-stream'
  const finish = (cancel: boolean) => invoke<Reply>('upload_end', { id, cancel })
  const cancel = () => { void finish(true).catch(() => undefined) }
  signal.throwIfAborted()
  await invoke('upload_start', { id, call, file: { name, mime, size: file.size, content, fields, avatarUserId } })
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const chunkSize = (android ? 192 : 512) * 1024
    for (let offset = 0; offset < file.size; offset += chunkSize) {
      signal.throwIfAborted()
      const bytes = await file.slice(offset, offset + chunkSize).arrayBuffer()
      if (android) await invoke('upload_chunk', { id, base64: encode64(bytes) })
      else await invoke('upload_chunk', new Uint8Array(bytes), { headers: { 'x-upload-id': id } })
      progress(Math.min(99, Math.round(100 * (offset + bytes.byteLength) / file.size)))
    }
    signal.throwIfAborted()
    return await finish(false)
  } catch (error) {
    if (error === 'upload-ended' && !signal.aborted) return finish(false)
    cancel()
    throw error
  } finally { signal.removeEventListener('abort', cancel) }
}
