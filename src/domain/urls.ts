import { ClientError } from './errors'
import type { Attachment, Room, Server } from './model'

export const loopback = (url: URL) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
const unsafePath = /(?:^|\/)(?:\.|%2e){1,2}(?:$|\/)|%(?:2f|5c)|\\|[\u0000-\u001f]/i

export function serverUrl(input: string): string {
  const value = input.trim()
  const fail = new ClientError('invalid-server')
  if (!value || unsafePath.test(value) || /[?#\s]/.test(value)) throw fail
  let url: URL
  try {
    url = new URL(value.includes('://') ? value : `https://${value}`)
  } catch { throw fail }
  if (url.username || url.password || !url.hostname || url.pathname.includes('//')
    || url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback(url))) throw fail
  return url.href.replace(/\/+$/, '')
}

export const socketUrl = (server: string) => serverUrl(server).replace(/^http/, 'ws') + '/websocket'

const route = { c: 'channel', p: 'group', d: 'direct', l: 'live' } as const

export function messageUrl(server: string, room: Room, id: string) {
  const identifier = room.type === 'd' || room.type === 'l' ? room.id : room.name
  return `${serverUrl(server)}/${route[room.type]}/${encodeURIComponent(identifier)}?msg=${encodeURIComponent(id)}`
}

export function roomLink(server: string, href: string) {
  const base = new URL(serverUrl(server) + '/')
  const link = new URL(href)
  if (link.origin !== base.origin || link.username || link.password || !link.pathname.startsWith(base.pathname)) return
  const relative = link.pathname.slice(base.pathname.length)
  const match = /^(channel|group|direct|live)\/([^/]+)\/?$/.exec(relative)
  if (!match) return
  const type = (Object.keys(route) as Room['type'][]).find(t => route[t] === match[1])!
  const id = link.searchParams.get('msg') || ''
  let name = ''
  try { name = decodeURIComponent(match[2]!) } catch { throw new ClientError('invalid') }
  if (!name || name.length > 512 || id.length > 256 || /[/\\\u0000-\u001f]/.test(name + id)) throw new ClientError('invalid')
  return { type, name, id }
}

export const workspaceImage = /^\/(?:assets\/[a-zA-Z0-9_]{1,96}\.(?:png|jpe?g|svg|ico)|images\/logo\/[a-zA-Z0-9_-]{1,96}\.(?:png|svg)|favicon\.ico)$/

export function assetPath(server: string, input: string): string {
  const base = new URL(serverUrl(server))
  const fail = new ClientError('denied')
  if (unsafePath.test(input.split('?')[0] ?? '') || input.startsWith('//')) throw fail
  let target: URL
  try { target = new URL(input, base.origin) } catch { throw fail }
  if (target.origin !== base.origin || target.username || target.password) throw fail
  let path = target.pathname
  if (base.pathname !== '/' && path.startsWith(base.pathname + '/')) path = path.slice(base.pathname.length)
  if (!workspaceImage.test(path) && !/^\/(?:avatar|file-upload|video-preview|ufs|emoji-custom|custom-sounds|sounds|data-export|api\/v1\/rooms\.media)\//.test(path)) throw fail
  for (const param of [...target.searchParams.keys()]) {
    if (/^(?:rc_uid|rc_token|authToken|x-auth-token)$/i.test(param)) target.searchParams.delete(param)
  }
  return path + target.search
}

export function videoPoster(server: Pick<Server, 'build' | 'url'>, file: Pick<Attachment, 'kind' | 'url' | 'encryption' | 'id'>) {
  if (file.kind !== 'video' || file.encryption) return
  const release = /^\d+\.\d+\.\d+-r(\d+)$/.exec(server.build ?? '')
  if (!release || Number(release[1]) < 22) return
  try {
    const path = assetPath(server.url, file.url).split('?')[0]!
    const match = /^\/file-upload\/([^/]+)\/[^/]+$/.exec(path)
    if (!match || file.id && decodeURIComponent(match[1]!) !== file.id) return
    return path.replace('/file-upload/', '/video-preview/')
  } catch { return }
}

export function externalLink(input: string) {
  try {
    const url = new URL(input)
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url.href
  } catch { /* Leave malformed links as text. */ }
  return ''
}
