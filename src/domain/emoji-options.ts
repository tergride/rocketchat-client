import { emojiCode } from './markup'

interface CompactEmoji {
  label: string
  unicode: string
  group?: number
  order?: number
  tags?: string[]
}

export interface EmojiOption { code: string; label: string; group: number; keywords: string }

export const emojiGroups = ['faces', 'people', 'body', 'nature', 'food', 'travel', 'activities', 'objects', 'symbols', 'flags'] as const
const catalogues = new Map<string, Promise<EmojiOption[]>>()

export function emojiIndex(locale: string) {
  const language = locale === 'ru' ? 'ru' : 'en'
  let cached = catalogues.get(language)
  if (!cached) {
    cached = (language === 'ru' ? import('emojibase-data/ru/compact.json') : import('emojibase-data/en/compact.json'))
      .then(module => {
        const catalog: CompactEmoji[] = module.default
        return [...catalog].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
          .flatMap(item => {
            const code = emojiCode(item.unicode)
            return code && item.group !== undefined && item.group !== 2 ?
              [{ code, label: item.label, group: item.group, keywords: [item.label, ...item.tags ?? []].join(' ').toLowerCase() }] : []
          })
      }).catch(() => { catalogues.delete(language); return [] })
    catalogues.set(language, cached)
  }
  return cached
}
