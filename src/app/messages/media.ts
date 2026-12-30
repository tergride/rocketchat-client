import { isTauri } from '../../platform/device'
import { fileName, saveFile } from '../../platform/files'
import type { Workspace } from '../sessions/workspace'
import type { AssetLoad, Attachment } from '../../domain/model'
import { AttachmentTransfer } from './transfer'
import { videoPoster } from '../../domain/urls'
import { MB } from '../../domain/settings'
import { ClientError } from '../../domain/errors'
import { decryptFile } from '../../rocket/encryption/files'

type DownloadGroup = Map<string, AttachmentTransfer>
const requests = new WeakMap<Workspace, Map<Attachment['kind'], DownloadGroup>>()

const revisions = new WeakMap<Workspace, Map<string, number>>()
export function invalidateRoomDownloads(ws: Workspace, rid: string) {
  const versions = revisions.get(ws) ?? new Map<string, number>()
  revisions.set(ws, versions)
  versions.set(rid, (versions.get(rid) ?? 0) + 1)
  for (const group of requests.get(ws)?.values() ?? []) {
    for (const [key, request] of group) if (JSON.parse(key)[0] === rid) request.cancel()
  }
}

export function invalidateDownloads(ws: Workspace, kind: Attachment['kind'] | 'media') {
  const groups = requests.get(ws)
  if (!groups) return
  for (const [type, group] of groups) {
    if (kind !== 'media' && type !== kind) continue
    groups.delete(type)
    for (const request of group.values()) request.cancel()
  }
  if (!groups.size) requests.delete(ws)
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

export async function attachment(ws: Workspace, rid: string, file: Attachment, auto: boolean, limitMB = 0, load?: AssetLoad) {
  const data = await download(ws, rid, file, auto, limitMB, load)
  if (load?.signal.aborted) throw new ClientError('cancel')
  const result = await openFile(ws, rid, file, data)
  if (load?.signal.aborted) throw new ClientError('cancel')
  return result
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

export async function thumbnail(ws: Workspace, rid: string, file: Attachment, limitMB: number, load?: AssetLoad) {
  const thumb = file.thumb || videoPoster(ws.server, file)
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
  const data = await attachment(ws, rid, { ...file, url: thumb, kind: 'thumbnail', size: 0 }, true, bound, load)
  if (data.size <= bound * MB && /^image\/(?:png|jpe?g|gif|webp|avif)\b/i.test(data.type)) return data
}

async function download(ws: Workspace, rid: string, file: Attachment, auto: boolean, limitMB: number, load?: AssetLoad) {
  if (load?.signal.aborted) throw new ClientError('cancel')
  checkAccess(ws, rid, file)
  const groups = requests.get(ws) ?? new Map<Attachment['kind'], DownloadGroup>()
  requests.set(ws, groups)
  const inflight = groups.get(file.kind) ?? new Map<string, AttachmentTransfer>()
  groups.set(file.kind, inflight)
  const revision = revisions.get(ws)?.get(rid)
  const active = () => revision === revisions.get(ws)?.get(rid) && requests.get(ws)?.get(file.kind) === inflight && !ws.closedSession && ws.findRoom(rid)
  const cached = await ws.disk?.media(rid, file.url, !auto)
  if (!active() || load?.signal.aborted) throw new ClientError('cancel')
  if (cached) return cached
  if (!ws.online) throw new ClientError('offline', 'errors.downloadOffline')
  const key = JSON.stringify([rid, file.url])
  const maxBytes = auto && limitMB > 0 ? limitMB * MB : maxDownload(ws, file)
  const existing = inflight.get(key)
  if (existing) return existing.join(maxBytes, load)
  const request = new AttachmentTransfer(async options => {
    const data = await ws.client.asset(file.url, maxBytes, options)
    if (!active() || options.signal.aborted) throw new ClientError('cancel')
    await ws.disk?.saveMedia(rid, file.url, file.kind, data).catch(() => undefined)
    if (!active() || options.signal.aborted) throw new ClientError('cancel')
    return data
  }, () => { if (inflight.get(key) === request) inflight.delete(key) })
  inflight.set(key, request)
  return request.join(maxBytes, load)
}
