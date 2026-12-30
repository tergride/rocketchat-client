import type { Message } from './model'

export type MessageTask = 'forward' | 'reactions' | 'report'
export interface MessageTools {
  report(id: string, description: string): Promise<void>
  languages(locale: string): Promise<{ value: string; label: string }[]>
  autoTranslate(rid: string, enabled: boolean, target: string): Promise<void>
  translate(rid: string, id: string, target: string): Promise<Message>
}

export function translated(entry: { translations?: Record<string, string> }, language?: string) {
  if (!language || !entry.translations) return
  const key = language.toLowerCase()
  const base = key.split('-')[0]!
  if (Object.hasOwn(entry.translations, key)) return entry.translations[key]
  return Object.hasOwn(entry.translations, base) ? entry.translations[base] : undefined
}

export function hasTranslation(message: Message, language: string) {
  return !!(translated(message, language) || message.attachments.some(file => translated(file, language)) ||
    message.quotes?.some(quote => translated(quote, language)) || message.cards?.some(card => translated(card, language)))
}
