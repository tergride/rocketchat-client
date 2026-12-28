import { isTauri } from '../../platform/device'
import { fileName, saveFile } from '../../platform/files'
import type { Workspace } from '../sessions/workspace'
import type { Attachment } from '../../domain/model'
import { MB } from '../../domain/settings'
import { ClientError } from '../../domain/errors'
import { decryptFile } from '../../rocket/encryption/files'

type DownloadGroup = Map<string, Promise<Blob>>
const requests = new WeakMap<Workspace, Map<Attachment['kind'], DownloadGroup>>()

export function invalidateDownloads(ws: Workspace, kind: Attachment['kind'] | 'media') {
  if (kind === 'media') requests.delete(ws)
  else requests.get(ws)?.delete(kind)
}

function checkAccess(ws: Workspace, rid: string, file: Attachment) {
  const room = ws.findRoom(rid)
  if (ws.closedSession || !room || file.encryption && room.keyState !== 'ready') throw new ClientError('denied')
}

async function openFile(ws: Workspace, rid: string, file: Attachment, data: Blob) {
  checkAccess(ws, rid, file)
  if (!file.encryption) return data
  const decrypted = await decryptFile(data, file.type, file.encryption)
  checkAccess(ws, rid, file)
  return decrypted
}

export async function cachedAttachment(ws: Workspace, rid: string, file: Attachment) {
  checkAccess(ws, rid, file)
  const data = await ws.disk?.media(rid, file.url, false)
  if (data) return openFile(ws, rid, file, data)
}

export async function attachment(ws: Workspace, rid: string, file: Attachment, auto: boolean, limitMB = 0) {
  const data = await download(ws, rid, file, auto, limitMB)
  return openFile(ws, rid, file, data)
}

const maxDownload = (ws: Workspace, file: Attachment) => Math.max(128 * MB, file.size, ws.server.maxFile)

export async function saveAttachment(ws: Workspace, rid: string, file: Attachment, loaded?: Blob) {
  checkAccess(ws, rid, file)
  const native = isTauri() && !file.encryption && ws.online && ws.client.saveAsset
  if (!loaded && native && (file.size >= 16 * MB || !file.size)) {
    const cached = await cachedAttachment(ws, rid, file)
    checkAccess(ws, rid, file)
    if (cached) return saveFile(cached, file.name)
    return native.call(ws.client, file.url, maxDownload(ws, file), fileName(file.name))
  }
  const data = loaded ?? await attachment(ws, rid, file, false)
  checkAccess(ws, rid, file)
  return saveFile(data, file.name)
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
  checkAccess(ws, rid, file)
  const groups = requests.get(ws) ?? new Map<Attachment['kind'], DownloadGroup>()
  requests.set(ws, groups)
  const inflight = groups.get(file.kind) ?? new Map<string, Promise<Blob>>()
  groups.set(file.kind, inflight)
  const active = () => requests.get(ws)?.get(file.kind) === inflight && !ws.closedSession && ws.findRoom(rid)
  const cached = await ws.disk?.media(rid, file.url, !auto)
  if (!active()) throw new ClientError('cancel')
  if (cached) return cached
  if (!ws.online) throw new ClientError('offline', 'errors.downloadOffline')
  const key = JSON.stringify([rid, file.url])
  const existing = inflight.get(key)
  if (existing) return existing
  const maxBytes = auto && limitMB > 0 ? limitMB * MB : maxDownload(ws, file)
  const request = ws.client.asset(file.url, maxBytes).then(async data => {
    if (!active()) throw new ClientError('cancel')
    await ws.disk?.saveMedia(rid, file.url, file.kind, data).catch(() => undefined)
    if (!active()) throw new ClientError('cancel')
    return data
  }).finally(() => inflight.delete(key))
  inflight.set(key, request)
  return request
}
