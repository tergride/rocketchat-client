import type { AdminPage } from './console'
import { ClientError } from '../errors'

export type MediaKind = 'emoji' | 'sound'
export interface Resource {
  id: string
  name: string
  aliases: string
  extension: string
}

export function validateMedia(kind: MediaKind, file: File, maxFile: number) {
  const valid = kind === 'sound' ? /\.(?:mp3|wav)$/i.test(file.name)
    : /^image\/(?:png|jpeg|gif|webp)$/.test(file.type)
  if (!file.size || !valid) throw new ClientError('invalid')
  const limit = kind === 'sound' ? 5 * 1024 * 1024 : maxFile
  if (limit > 0 && file.size > limit) throw new ClientError('large')
}

export interface ResourceApi {
  list(kind: MediaKind, name: string, offset: number): Promise<AdminPage<Resource>>
  save(kind: MediaKind, item: Resource, file?: File): Promise<void>
  remove(kind: MediaKind, id: string): Promise<void>
}
