import * as v from 'valibot'
import { languages } from '../i18n/catalog'
import { accountDefaults, defaults, type AccountSettings, type Preferences, type Rules } from '../domain/settings'

export const preferencesKey = 'rcclient.preferences.v1'
const size = v.pipe(v.number(), v.safeInteger(), v.minValue(0))
const limit = v.pipe(v.number(), v.safeInteger(), v.minValue(-1))

function rules(base: Rules) {
  return v.fallback(v.object({
    thumbnail: v.fallback(limit, base.thumbnail),
    image: v.fallback(limit, base.image),
    video: v.fallback(limit, base.video),
    audio: v.fallback(limit, base.audio),
    document: v.fallback(limit, base.document),
  }), base)
}

export function preferences(value: unknown, base = defaults()): Preferences {
  const { desktop, wifi, cellular, roaming } = base.loading
  const schema = v.object({
    version: v.optional(v.picklist([1, 2])),
    language: v.fallback(v.picklist(['system', ...languages]), base.language),
    theme: v.fallback(v.picklist(['system', 'dark', 'light']), base.theme),
    dense: v.fallback(v.boolean(), base.dense),
    autoUpdates: v.fallback(v.boolean(), base.autoUpdates),
    betaUpdates: v.fallback(v.boolean(), base.betaUpdates),
    closeToTray: v.fallback(v.boolean(), base.closeToTray),
    enterToSend: v.fallback(v.boolean(), base.enterToSend),
    showPreviews: v.fallback(v.boolean(), base.showPreviews),
    historyMB: v.fallback(size, base.historyMB),
    historyDays: v.fallback(size, base.historyDays),
    mediaMB: v.fallback(size, base.mediaMB),
    mediaDays: v.fallback(size, base.mediaDays),
    outboxMB: v.fallback(size, base.outboxMB),
    loading: v.fallback(v.object({
      desktop: rules(desktop), wifi: rules(wifi), cellular: rules(cellular), roaming: rules(roaming),
    }), base.loading),
  })
  const result = v.safeParse(schema, value)
  if (!result.success) return base
  const { version: _version, ...settings } = result.output
  return settings
}

export function loadPreferences(mobile: boolean) {
  try { return preferences(JSON.parse(localStorage.getItem(preferencesKey) ?? 'null'), defaults(mobile)) }
  catch { return defaults(mobile) }
}

const base = accountDefaults()
export const accountSettings = v.fallback(v.object({
  notifications: v.fallback(v.boolean(), base.notifications),
  mode: v.fallback(v.picklist(['full', 'sender', 'private']), base.mode),
  locked: v.fallback(v.picklist(['same', 'sender', 'private', 'hidden']), base.locked),
  background: v.fallback(v.boolean(), base.background),
  sound: v.fallback(v.boolean(), base.sound),
  sendTyping: v.fallback(v.boolean(), base.sendTyping),
}), (): AccountSettings => accountDefaults())
