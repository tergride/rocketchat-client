import { isTauri } from '../platform/device'
import { nativeAsset, saveNativeAsset, nativeUpload, nativeRequest, type ResourceFields, type Call, type Reply } from '../platform/network'
import type { AssetLoad, Auth } from '../domain/model'
import { object, string, strings, type Json } from './decode'
import { ClientError, problem } from '../domain/errors'
import { responseError, retryDelay } from './errors'
import { assetPath, loopback, serverUrl } from '../domain/urls'

type Query = Record<string, string | boolean | number | string[] | undefined>
type SecondFactor = { method: string; code: string }

function payload(response: Reply, login = false): Json {
  const { status } = response
  const body = object(response.data)
  if (status < 200 || status >= 300 || body.success === false || body.status === 'error') {
    const tag = [body.errorType, body.error, body.message].map(string).join(' ')
    const error = responseError(status, tag, login, response, object(body.details).timeToReset)
    if (error.key === 'security.ownedRooms') {
      const details = object(body.details)
      const transfer = strings(details.shouldChangeOwner)
      const remove = strings(details.shouldBeRemoved)
      if (transfer.length || remove.length) error.ownership = { transfer, remove }
    }
    if (error.reason === '2fa' || error.reason === 'bad-code') {
      const method = object(body.details).method
      if (method === 'email' || method === 'totp' || method === 'password') error.factor = method
    }
    throw error
  }
  if (!Object.keys(body).length) throw new ClientError('invalid')
  return body
}

function localHeaders(call: Call): Headers {
  if (!import.meta.env.DEV || !loopback(new URL(call.server))) {
    throw new ClientError('denied', 'errors.desktopRequired')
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
    rateLimitRemaining: response.headers.get('x-ratelimit-remaining'),
    retryAfter: response.headers.get('retry-after'), rateLimitReset: response.headers.get('x-ratelimit-reset'),
  }
}

async function localAsset(call: Call, limit: number, load?: AssetLoad) {
  load?.signal.throwIfAborted()
  const controller = new AbortController()
  const cancel = () => controller.abort()
  const timeout = setTimeout(() => controller.abort(new DOMException('Timed out', 'TimeoutError')), 35000)
  load?.signal.addEventListener('abort', cancel, { once: true })
  try {
    const response = await localFetch(call, { headers: localHeaders(call), signal: controller.signal })
    if (!response.ok) throw responseError(response.status, '', false)
    if (Number(response.headers.get('content-length')) > limit) throw new ClientError('large')
    const reader = response.body?.getReader()
    if (!reader) {
      const file = await response.blob()
      if (file.size > limit) throw new ClientError('large')
      return file
    }
    const parts: BlobPart[] = []
    let received = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        received += value.byteLength
        if (received > limit) throw new ClientError('large')
        parts.push(value)
        load?.progress?.(received)
      }
    } finally { reader.releaseLock() }
    controller.signal.throwIfAborted()
    return new Blob(parts, { type: response.headers.get('content-type') ?? '' })
  } catch (issue) {
    controller.abort()
    throw issue
  } finally {
    clearTimeout(timeout)
    load?.signal.removeEventListener('abort', cancel)
  }
}

export class Transport {
  readonly server: string
  private offset = 0
  private readonly reads = new Map<string, Promise<Json>>()
  private readonly blockedUntil = new Map<string, number>()
  private checkingSession?: Promise<void>
  constructor(server: string, private readonly auth?: Auth) {
    this.server = serverUrl(server)
  }

  serverTime() { return Date.now() + this.offset }

  get(endpoint: string, params: Query = {}) {
    return this.read(endpoint === 'info' ? '/api/info' : '/api/v1/' + endpoint, params)
  }

  private read(path: string, params: Query) {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (Array.isArray(value)) for (const item of value) query.append(key + '[]', item)
      else if (value !== undefined) query.set(key, String(value))
    }
    const key = path + (query.size ? '?' + query.toString() : '')
    const pending = this.reads.get(key)
    if (pending) return pending
    const blocked = this.blockedUntil.get(path)
    if (blocked && blocked > Date.now()) return Promise.reject(new ClientError('rate', undefined, blocked - Date.now()))
    this.blockedUntil.delete(path)
    const request = this.request(key, 'GET').finally(() => this.reads.delete(key))
    this.reads.set(key, request)
    return request
  }

  mention(body: Json) {
    if (!this.auth) throw new ClientError('denied')
    return this.request('/api/apps/ui.interaction/mention-core', 'POST', body)
  }

  postArray(endpoint: string, body: Json[]) {
    return this.request('/api/v1/' + endpoint, 'POST', body)
  }

  post(endpoint: string, body: Json = {}, twoFactor?: SecondFactor) {
    return this.request('/api/v1/' + endpoint, 'POST', body, twoFactor)
  }

  // An empty logout response is ambiguous. Only a fresh check of the same session can confirm it ended.
  private async confirmLogout(): Promise<Json> {
    try {
      await this.request('/api/v1/me', 'GET')
    } catch (error) {
      if (problem(error).reason === 'expired') return { success: true }
      throw error
    }
    throw new ClientError('invalid')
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

  list(endpoint: string, params: Query = {}) {
    return this.get(endpoint, params).then(data => data.items)
  }

  update(endpoint: string, body: Json, twoFactor?: SecondFactor) {
    return this.request('/api/v1/' + endpoint, 'PUT', body, twoFactor)
  }

  remove(endpoint: string, twoFactor?: SecondFactor) {
    return this.request('/api/v1/' + endpoint, 'DELETE', undefined, twoFactor)
  }

  private async request(path: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE', body?: Json | Json[], twoFactor?: SecondFactor) {
    const call = { server: this.server, path, auth: this.auth }
    try {
      let response: Reply
      if (isTauri()) {
        response = await nativeRequest(call, method, body, twoFactor)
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
      if (method === 'GET' && response.rateLimitRemaining === '0' && response.rateLimitReset) {
        this.pause(path, retryDelay(response, undefined))
      }
      if (this.auth && path === '/api/v1/logout' && method === 'POST' &&
          (response.status === 200 || response.status === 204) && response.data == null) return this.confirmLogout()
      if (Array.isArray(response.data) && response.status === 200) return { items: response.data }
      if (method === 'POST' && path === '/api/v1/oauth-apps.delete' && response.status === 200 && response.data === true) return { success: true }
      if (response.status === 204 && method === 'DELETE') return { success: true }
      if (method === 'DELETE' && response.status === 200 && /^\/api\/v1\/livechat\/units\/[^/?]+$/.test(path) && typeof response.data === 'number') {
        if (response.data !== 1) throw new ClientError('conflict')
        return { success: true }
      }
      return payload(response, path === '/api/v1/login')
    } catch (error) {
      if (method === 'GET' && error instanceof ClientError && error.reason === 'rate' && error.retryMs) {
        this.pause(path, error.retryMs)
      }
      return this.reject(error, path)
    }
  }

  private pause(path: string, delay: number) {
    const endpoint = path.split('?')[0]!
    this.blockedUntil.set(endpoint, Math.max(this.blockedUntil.get(endpoint) ?? 0, Date.now() + delay))
  }

  async saveAsset(input: string, limit: number, name: string) {
    const call = { server: this.server, path: assetPath(this.server, input), auth: this.auth }
    try { return await saveNativeAsset(call, limit, name) }
    catch (error) { throw problem(error) }
  }

  async asset(input: string, limit: number, load?: AssetLoad) {
    const call = { server: this.server, path: assetPath(this.server, input), auth: this.auth }
    try {
      return await (isTauri() ? nativeAsset(call, limit, load) : localAsset(call, limit, load))
    } catch (error) { throw problem(error) }
  }

  async upload(rid: string, file: Blob, name: string, progress: (percent: number) => void, signal: AbortSignal, content?: string) {
    return this.multipart('/api/v1/rooms.media/' + encodeURIComponent(rid), file, name, progress, signal, content)
  }

  uploadAvatar(file: File, service?: string, avatarUserId?: string) {
    return this.multipart('/api/v1/users.setAvatar', file, file.name, () => {}, new AbortController().signal, service, undefined, avatarUserId)
  }

  uploadAsset(name: string, file: File) {
    return this.multipart('/api/v1/assets.setAsset', file, file.name, () => {}, new AbortController().signal, undefined, { name })
  }

  resource(kind: 'emoji' | 'sound', fields: ResourceFields, file?: File) {
    if (!fields._id && !file?.size) throw new ClientError('invalid')
    const endpoint = (kind === 'emoji' ? 'emoji-custom.' : 'custom-sounds.') + (fields._id ? 'update' : 'create')
    return this.multipart('/api/v1/' + endpoint, file ?? new Blob(), file?.name ?? '', () => {}, new AbortController().signal, undefined, fields)
  }

  private async multipart(path: string, file: Blob, name: string, progress: (percent: number) => void, signal: AbortSignal, content?: string, fields?: ResourceFields, avatarUserId?: string) {
    const call = { server: this.server, path, auth: this.auth }
    try {
      let response: Reply
      if (isTauri()) response = await nativeUpload(call, file, name, progress, signal, content, fields, avatarUserId)
      else {
        const form = new FormData()
        if (avatarUserId && path === '/api/v1/users.setAvatar') form.append('userId', avatarUserId)
        if (content) form.append(path === '/api/v1/users.setAvatar' ? 'service' : 'content', content)
        if (path === '/api/v1/assets.setAsset' && fields) {
          form.append('assetName', fields.name)
          form.append('asset', file, name)
        } else if (fields) {
          if (fields._id) form.append('_id', fields._id)
          if (fields.aliases !== undefined) form.append('aliases', fields.aliases)
          form.append('name', fields.name)
          if (file.size) form.append(path.startsWith('/api/v1/emoji-custom.') ? 'emoji' : 'sound', file, name)
        } else form.append(path === '/api/v1/users.setAvatar' ? 'image' : 'file', file, name)
        response = await json(await localFetch(call, { method: 'POST', headers: localHeaders(call), body: form, signal }))
      }
      return payload(response)
    } catch (error) {
      if (signal.aborted) throw new ClientError('cancel')
      return this.reject(error, call.path)
    }
  }
}
