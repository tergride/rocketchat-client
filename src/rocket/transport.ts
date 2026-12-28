import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import { encode64 } from '../domain/base64'
import type { Auth } from '../domain/model'
import { android } from '../domain/settings'
import { object, string, type Json } from './decode'
import { ClientError, problem, responseError, type RetryHeaders } from './errors'
import { assetPath, loopback, serverUrl } from './urls'

interface Reply extends RetryHeaders {
  status: number
  data: unknown
}

interface Call {
  server: string
  path: string
  auth?: Auth
}

type Query = Record<string, string | boolean | number | string[] | undefined>
type SecondFactor = { method: string; code: string }

function payload(response: Reply, login = false): Json {
  const { status } = response
  const body = object(response.data)
  if (status < 200 || status >= 300 || body.success === false || body.status === 'error') {
    const tag = [body.errorType, body.error, body.message].map(string).join(' ')
    const error = responseError(status, tag, login, response, object(body.details).timeToReset)
    if (login && (error.reason === '2fa' || error.reason === 'bad-code')) {
      const method = object(body.details).method
      if (method === 'email' || method === 'totp') error.factor = method
    }
    throw error
  }
  if (!Object.keys(body).length) throw new ClientError('invalid')
  return body
}

function localHeaders(call: Call): Headers {
  if (!import.meta.env.DEV || !loopback(new URL(call.server))) {
    throw new ClientError('denied', 'Для подключения к серверу откройте приложение Tauri. В браузере доступно демо.')
  }
  const headers = new Headers()
  if (call.auth) {
    headers.set('X-User-Id', call.auth.userId)
    headers.set('X-Auth-Token', call.auth.token)
  }
  return headers
}

async function localFetch(call: Call, options: RequestInit) {
  const res = await fetch(call.server + call.path, {
    redirect: 'manual', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(35000), ...options,
  })
  if (res.type === 'opaqueredirect') throw new ClientError('redirect')
  return res
}

async function json(response: Response): Promise<Reply> {
  const data: unknown = await response.json().catch(error => {
    if (error instanceof SyntaxError) return undefined
    throw error
  })
  return {
    status: response.status, data, date: response.headers.get('date'),
    retryAfter: response.headers.get('retry-after'), rateLimitReset: response.headers.get('x-ratelimit-reset'),
  }
}

async function nativeAsset(call: Call, limit: number) {
  const chunks = new Channel<ArrayBuffer | number[]>()
  const parts: ArrayBuffer[] = []
  let done!: () => void
  const completed = new Promise<void>(resolve => { done = resolve })
  chunks.onmessage = part => {
    const bytes = Array.isArray(part) ? Uint8Array.from(part).buffer : part
    if (!bytes.byteLength) done()
    else parts.push(bytes)
  }
  const type = await invoke<string>('asset_request', { call, limit, chunks })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([completed, new Promise<void>((_, reject) => {
      timer = setTimeout(() => reject(new ClientError('offline')), 10000)
    })])
    return new Blob(parts, { type })
  } finally { clearTimeout(timer) }
}

async function nativeUpload(call: Call, file: Blob, name: string, progress: (percent: number) => void, signal: AbortSignal, content?: string) {
  const id = crypto.randomUUID()
  const mime = file.type || 'application/octet-stream'
  const finish = (cancel: boolean) => invoke<Reply>('upload_end', { id, cancel })
  const cancel = () => { void finish(true).catch(() => undefined) }
  signal.throwIfAborted()
  await invoke('upload_start', { id, call, file: { name, mime, size: file.size, content } })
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

export class Transport {
  readonly server: string
  private offset = 0
  private checkingSession?: Promise<void>
  constructor(server: string, private readonly auth?: Auth) {
    this.server = serverUrl(server)
  }

  serverTime() { return Date.now() + this.offset }

  get(endpoint: string, params: Query = {}) {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (Array.isArray(value)) for (const item of value) query.append(key + '[]', item)
      else if (value !== undefined) query.set(key, String(value))
    }
    const path = endpoint === 'info' ? '/api/info' : '/api/v1/' + endpoint
    return this.request(path + (query.size ? '?' + query.toString() : ''), 'GET')
  }

  post(endpoint: string, body: Json = {}, twoFactor?: SecondFactor) {
    return this.request('/api/v1/' + endpoint, 'POST', body, twoFactor)
  }

  private async reject(error: unknown, path: string): Promise<never> {
    const issue = problem(error)
    // Some endpoints answer 401 for a room-level permission failure. Only me can invalidate the session.
    if (issue.reason !== 'expired' || !this.auth || path === '/api/v1/me' || path === '/api/v1/logout') throw issue
    this.checkingSession ??= this.get('me').then(profile => {
      if (profile._id !== this.auth?.userId) throw new ClientError('expired')
    }).finally(() => { this.checkingSession = undefined })
    await this.checkingSession
    throw new ClientError('denied')
  }

  private async request(path: string, method: 'GET' | 'POST', body?: Json, twoFactor?: SecondFactor) {
    const call = { server: this.server, path, auth: this.auth }
    try {
      let response: Reply
      if (isTauri()) {
        response = await invoke<Reply>('api_request', { call, method, body, twoFactor })
      } else {
        const headers = localHeaders(call)
        if (body) headers.set('Content-Type', 'application/json')
        if (twoFactor) {
          headers.set('x-2fa-code', twoFactor.code)
          headers.set('x-2fa-method', twoFactor.method)
        }
        response = await json(await localFetch(call, { method, headers, body: body && JSON.stringify(body) }))
      }
      const serverTime = Date.parse(response.date ?? '')
      if (Number.isFinite(serverTime) && serverTime > 0) this.offset = serverTime - Date.now()
      const result = object(response.data)
      // FOSS getSingleMessage returns API.failure() without an error code only for a missing ID.
      if (path.startsWith('/api/v1/chat.getMessage?') && response.status === 400 &&
        result.success === false && Object.keys(result).length === 1) throw new ClientError('missing')
      if (path.startsWith('/api/v1/rooms.mediaConfirm/') && response.status === 400 &&
        (result.errorType === 'invalid-file' || result.error === 'invalid-file')) throw new ClientError('missing-upload')
      return payload(response, path === '/api/v1/login')
    } catch (error) { return this.reject(error, path) }
  }

  async asset(input: string, limit: number) {
    const call = { server: this.server, path: assetPath(this.server, input), auth: this.auth }
    try {
      if (isTauri()) return await nativeAsset(call, limit)
      const res = await localFetch(call, { headers: localHeaders(call) })
      if (!res.ok) throw responseError(res.status, '', false)
      const data = await res.blob()
      if (data.size > limit) throw new ClientError('large')
      return data
    } catch (error) { throw problem(error) }
  }

  async upload(rid: string, file: Blob, name: string, progress: (percent: number) => void, signal: AbortSignal, content?: string) {
    const call = { server: this.server, path: '/api/v1/rooms.media/' + encodeURIComponent(rid), auth: this.auth }
    try {
      let response: Reply
      if (isTauri()) response = await nativeUpload(call, file, name, progress, signal, content)
      else {
        const form = new FormData()
        if (content) form.append('content', content)
        form.append('file', file, name)
        response = await json(await localFetch(call, { method: 'POST', headers: localHeaders(call), body: form, signal }))
      }
      return payload(response)
    } catch (error) {
      if (signal.aborted) throw new ClientError('cancel')
      return this.reject(error, call.path)
    }
  }
}
