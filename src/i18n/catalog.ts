import en_accounts from './en/accounts.json'
import en_chat from './en/chat.json'
import en_common from './en/common.json'
import en_demo from './en/demo.json'
import en_errors from './en/errors.json'
import en_events from './en/events.json'
import en_native from './en/native.json'
import en_rooms from './en/rooms.json'
import en_security from './en/security.json'
import en_settings from './en/settings.json'
import en_storage from './en/storage.json'
import ru_accounts from './ru/accounts.json'
import ru_chat from './ru/chat.json'
import ru_common from './ru/common.json'
import ru_demo from './ru/demo.json'
import ru_errors from './ru/errors.json'
import ru_events from './ru/events.json'
import ru_native from './ru/native.json'
import ru_rooms from './ru/rooms.json'
import ru_security from './ru/security.json'
import ru_settings from './ru/settings.json'
import ru_storage from './ru/storage.json'

export const languages = ['en', 'ru'] as const
export type Language = (typeof languages)[number]
export type LanguagePreference = 'system' | Language

export const catalogs = {
  en: {
    accounts: en_accounts,
    chat: en_chat,
    common: en_common,
    demo: en_demo,
    errors: en_errors,
    events: en_events,
    native: en_native,
    rooms: en_rooms,
    security: en_security,
    settings: en_settings,
    storage: en_storage,
  },
  ru: {
    accounts: ru_accounts,
    chat: ru_chat,
    common: ru_common,
    demo: ru_demo,
    errors: ru_errors,
    events: ru_events,
    native: ru_native,
    rooms: ru_rooms,
    security: ru_security,
    settings: ru_settings,
    storage: ru_storage,
  },
} as const

type Catalog = typeof catalogs.en
export type TextKey = {
  [Group in keyof Catalog]: `${Group}.${keyof Catalog[Group] & string}`
}[keyof Catalog]
