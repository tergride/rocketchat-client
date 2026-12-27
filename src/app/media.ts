import { isTauri } from '@tauri-apps/api/core'
import type { Workspace } from './workspace'
import type { Attachment } from '../domain/model'
import { MB } from '../domain/settings'
import { ClientError } from '../rocket/errors'
import { externalLink } from '../rocket/urls'
import { decryptFile } from '../rocket/encryption/files'

export async function openExternal(href: string) {
  const safe = externalLink(href)
  if (!safe) throw new ClientError('denied')
  if (isTauri()) await (await import('@tauri-apps/plugin-opener')).openUrl(safe)
  else window.open(safe, '_blank', 'noopener,noreferrer')
}

export async function saveFile(data: Blob, name: string) {
  const filename = name.replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_').replace(/^\.+/, '').trim() || 'Вложение'
  if (isTauri()) {
    const { save } = await import('@tauri-apps/plugin-dialog')
    const { writeFile } = await import('@tauri-apps/plugin-fs')
    const target = await save({ defaultPath: filename })
    if (!target) return false
    await writeFile(target, data.stream())
  } else {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(data)
    link.download = filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 5000)
  }
  return true
}

const requests = new WeakMap<Workspace, Map<string, Promise<Blob>>>()
async function openFile(ws: Workspace, rid: string, file: Attachment, data: Blob) {
  const room = ws.findRoom(rid)
  if (ws.closedSession || !room) throw new ClientError('denied')
  if (!file.encryption) return data
  if (room.keyState !== 'ready') throw new ClientError('denied')
  return decryptFile(data, file.type, file.encryption)
}

export async function cachedAttachment(ws: Workspace, rid: string, file: Attachment) {
  const data = await ws.disk?.media(rid, file.url, false)
  if (data) return openFile(ws, rid, file, data)
}

export async function attachment(ws: Workspace, rid: string, file: Attachment, auto: boolean, limitMB = 0) {
  const data = await download(ws, rid, file, auto, limitMB)
  return openFile(ws, rid, file, data)
}

export async function thumbnail(ws: Workspace, rid: string, file: Attachment, limitMB: number) {
  const thumb = file.thumb
  if (!thumb || file.encryption || !limitMB || !ws.findRoom(rid) || ws.closedSession) return
  const bound = Math.min(2, limitMB > 0 ? limitMB : 2)
  const encoded = thumb.replace(/^data:image\/(?:jpeg|png|gif|webp);base64,/i, '')
  if (encoded.length <= Math.ceil(bound * MB / 3) * 4 && /^(?:iVBORw0KGgo|\/9j\/|R0lGOD|UklGR)[\w+/]+=*$/.test(encoded)) {
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0))
    if (bytes.length > bound * MB) return
    const type = encoded.startsWith('/9j/') ? 'jpeg' : encoded.startsWith('R0lGOD') ? 'gif' : encoded.startsWith('UklGR') ? 'webp' : 'png'
    return new Blob([bytes], { type: 'image/' + type })
  }
  if (!/^(?:\/|https?:\/\/)/i.test(thumb) || thumb === file.url) return
  const data = await attachment(ws, rid, { ...file, url: thumb, kind: 'thumbnail', size: 0 }, true, bound)
  if (data.size <= bound * MB && /^image\/(?:png|jpe?g|gif|webp|avif)\b/i.test(data.type)) return data
}

async function download(ws: Workspace, rid: string, file: Attachment, auto: boolean, limitMB: number) {
  if (!ws.findRoom(rid) || ws.closedSession) throw new ClientError('denied')
  const cached = await ws.disk?.media(rid, file.url, !auto)
  if (cached) return cached
  if (!ws.online) throw new ClientError('offline', 'Для загрузки вложения нужно подключение к серверу.')
  const inflight = requests.get(ws) ?? new Map<string, Promise<Blob>>()
  requests.set(ws, inflight)
  const key = JSON.stringify([rid, file.url])
  const existing = inflight.get(key)
  if (existing) return existing
  const maxBytes = auto && limitMB > 0 ? limitMB * MB : Math.max(128 * MB, file.size, ws.server.maxFile)
  const request = ws.client.asset(file.url, maxBytes).then(async data => {
    if (ws.closedSession || !ws.findRoom(rid)) throw new ClientError('denied')
    await ws.disk?.saveMedia(rid, file.url, file.kind, data).catch(() => undefined)
    return data
  }).finally(() => inflight.delete(key))
  inflight.set(key, request)
  return request
}
