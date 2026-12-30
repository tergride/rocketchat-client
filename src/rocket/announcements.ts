import type { Announcement, AnnouncementApi } from '../domain/announcements'
import { ClientError } from '../domain/errors'
import { externalLink } from '../domain/urls'
import { array, number, object, rows, string, time, type Json } from './json'
import { appId, messageCards } from './cards'
import { blockLabel, blockText } from './layout'
import type { Transport } from './transport'

function validId(id: string) { return /^[\w:-]{1,256}$/.test(id) }

export function personalAnnouncements(value: unknown): Announcement[] {
  return Object.values(object(value)).slice(0, 100).map(object).flatMap(row => {
    const id = string(row.id)
    if (!validId(id) || row.read === true) return []
    const tag = string(array(row.textArguments)[0])
    const version = row.text === 'New_version_available_(s)' && /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(tag) ? tag : undefined
    return [{
      id, title: blockLabel(row.title), text: blockText(row.text), priority: number(row.priority), version,
      link: externalLink(string(row.link)), warning: array(row.modifiers).includes('danger'),
    }]
  })
}

function localize(value: unknown, dictionary: Json, depth = 0): unknown {
  if (depth > 15 || value == null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(entry => localize(entry, dictionary, depth + 1))
  const row = object(value)
  return Object.fromEntries(Object.entries(row).map(([key, item]) => {
    if (['text', 'title', 'label', 'placeholder', 'hint'].includes(key) && typeof item === 'string') {
      return [key, string(dictionary[item]) || item]
    }
    return [key, localize(item, dictionary, depth + 1)]
  }))
}

export class Announcements implements AnnouncementApi {
  personal: Announcement[] = []
  private readonly sources = new WeakMap<Announcement, Json>()
  constructor(private readonly api: Pick<Transport, 'get' | 'post'>) {}

  async list(mobile: boolean) {
    const platform = mobile ? 'mobile' : 'web'
    const response = await this.api.get('banners', { platform })
    const now = Date.now()
    const result: Announcement[] = []
    for (const row of rows(response.banners).slice(0, 100)) {
      const id = string(row._id)
      const view = object(row.view)
      const expires = time(row.expireAt)
      if (!validId(id) || row.active === false || expires && expires <= now || time(row.startAt) > now ||
        Array.isArray(row.platform) && !row.platform.includes(platform) ||
        row.surface && row.surface !== 'banner' && row.surface !== 'modal' ||
        view.appId && !appId(string(view.appId))) continue
      const first = object(array(view.blocks)[0])
      const title = blockLabel(view.title) || blockLabel(first.title)
      const text = blockText(first.text)
      if (!title && !text && !array(view.blocks).length) continue
      const item: Announcement = {
        id, title, text, priority: number(row.priority), expires: expires || undefined, interactive: true,
        warning: ['danger', 'warning'].includes(string(view.variant)),
      }
      const translations = object(row.dictionary)
      if (row.dictionary) item.localized = Object.fromEntries(['ru', 'en'].map(code => {
        const words = { ...object(translations.en), ...object(translations[code]) }
        return [code, { title: blockLabel(words[title]) || title, text: blockText(words[text]) || text }]
      }))
      this.sources.set(item, row)
      result.push(item)
    }
    return result
  }

  open(item: Announcement, language: string) {
    const row = this.sources.get(item)
    if (!row || item.expires && Date.now() >= item.expires) throw new ClientError('missing')
    const dictionary = object(row.dictionary)
    const source = object(localize(row.view, { ...object(dictionary.en), ...object(dictionary[language]) }))
    return messageCards({ blocks: source.blocks, appId: source.appId }) ?? []
  }

  async dismiss(item: Announcement) {
    if (!this.sources.has(item) && !this.personal.includes(item)) throw new ClientError('missing')
    await this.api.post('banners.dismiss', { bannerId: item.id })
    this.personal = this.personal.filter(row => row.id !== item.id)
    this.sources.delete(item)
  }
}
