import { createI18n } from 'vue-i18n'
import { catalogs, type Language, type LanguagePreference, type TextKey } from './catalog'

export function resolveLanguage(preference: LanguagePreference, system: string): Language {
  if (preference !== 'system') return preference
  return system.split(/[-_]/, 1)[0]?.toLowerCase() === 'ru' ? 'ru' : 'en'
}

const russian = new Intl.PluralRules('ru')
export const i18n = createI18n({
  legacy: false,
  globalInjection: false,
  locale: 'en' as Language,
  fallbackLocale: 'en',
  messages: catalogs,
  pluralRules: {
    ru(count) {
      const form = russian.select(count)
      return form === 'one' ? 0 : form === 'few' ? 1 : 2
    },
  },
})

export const language = i18n.global.locale

export function applyLanguage(preference: LanguagePreference) {
  const resolved = resolveLanguage(preference, navigator.language)
  language.value = resolved
  document.documentElement.lang = resolved
}

export function t(key: TextKey, params?: Record<string, string | number>) {
  return params ? i18n.global.t(key, params) : i18n.global.t(key)
}

export function quantity(key: 'common.participants' | 'common.replies' | 'chat.toLatestCount', count: number) {
  return i18n.global.t(key, count)
}

// Older caches contain Russian descriptions. Only interpret client-generated fields.
const legacy = new Map<string, TextKey>()
for (const group of ['events', 'errors', 'common'] as const) {
  for (const [id, text] of Object.entries(catalogs.ru[group])) {
    legacy.set(text, `${group}.${id}` as TextKey)
  }
}

export function storedText(value: string) {
  const key = legacy.get(value) ?? value
  return i18n.global.te(key, 'en') ? t(key as TextKey) : value
}
