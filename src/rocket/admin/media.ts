import type { Resource, ResourceApi, MediaKind } from '../../domain/admin/media'
import { ClientError } from '../../domain/errors'
import { required, string, strings } from '../json'
import type { Transport } from '../transport'
import { page, pageSize } from './common'

export class Resources implements ResourceApi {
  constructor(private readonly api: Transport) {}

  async list(kind: MediaKind, name: string, offset: number) {
    const emoji = kind === 'emoji'
    const data = await this.api.get(emoji ? 'emoji-custom.all' : 'custom-sounds.list', {
      name: name.trim() || undefined, offset, count: pageSize,
    })
    return page<Resource>(data, emoji ? 'emojis' : 'sounds', row => ({
      id: required(row._id), name: required(row.name), extension: string(row.extension),
      aliases: strings(row.aliases).join(', '),
    }))
  }
  async save(kind: MediaKind, item: Resource, file?: File) {
    const emoji = kind === 'emoji'
    const name = emoji ? item.name.trim().replaceAll(':', '') : item.name.trim()
    const aliases = emoji ? item.aliases.trim().replaceAll(':', '') : undefined
    if (!name || (emoji && (/[\s,><&"'/\\()]/.test(name) || /[><&|"'/\\()]/.test(aliases ?? '')))) throw new ClientError('invalid')
    await this.api.resource(kind, { _id: item.id || undefined, name, aliases }, file)
  }
  async remove(kind: MediaKind, id: string) {
    if (kind === 'sound') await this.api.post('custom-sounds.delete', { _id: id })
    else await this.api.post('emoji-custom.delete', { emojiId: id })
  }
}
