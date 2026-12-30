import * as v from 'valibot'
import { digest } from '../domain/digest'
import { vault } from '../platform/vault'
import { nativeRecords } from '../platform/records'
import { languages } from '../i18n/catalog'
import { accountDefaults, defaults, themes, type AccountSettings, type Preferences, type Rules } from '../domain/settings'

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
    theme: v.fallback(v.picklist(themes), base.theme),
    motion: v.fallback(v.picklist(['system', 'reduce', 'full']), base.motion),
    scale: v.fallback(v.picklist([90, 100, 110, 125, 150]), base.scale),
    clock: v.fallback(v.picklist(['auto', 'h12', 'h23']), base.clock),
    roleLabels: v.fallback(v.boolean(), base.roleLabels),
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

const preferencesSlot = () => digest('rcclient:v1:preferences')

export async function restorePreferences() {
  const slot = await preferencesSlot()
  const raw = await vault.read(slot)
  if (raw !== null) return preferences(JSON.parse(raw), defaults(true))
  const value = loadPreferences(true)
  await savePreferences(value)
  return value
}

export async function savePreferences(value: Preferences) {
  const raw = JSON.stringify({ ...value, version: 2 })
  if (!nativeRecords) return localStorage.setItem(preferencesKey, raw)
  await vault.write(await preferencesSlot(), raw)
  try { localStorage.removeItem(preferencesKey) } catch { /* The vault now takes precedence. */ }
}

const base = accountDefaults()
export const accountSettings = v.fallback(v.object({
  emojiTone: v.fallback(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(5)), 0),
  threadFilter: v.fallback(v.picklist(['all', 'following', 'unread']), base.threadFilter),
  roomGrouping: v.fallback(v.picklist(['kind', 'activity', 'all']), base.roomGrouping),
  alphabetical: v.fallback(v.boolean(), base.alphabetical),
  sectionOrder: v.fallback(v.record(v.string(), v.picklist(['name', 'recent'])), () => ({})),
  foldedSections: v.fallback(v.array(v.string()), () => []),
  notifications: v.fallback(v.boolean(), base.notifications),
  mode: v.fallback(v.picklist(['full', 'sender', 'private']), base.mode),
  locked: v.fallback(v.picklist(['same', 'sender', 'private', 'hidden']), base.locked),
  background: v.fallback(v.boolean(), base.background),
  sound: v.fallback(v.boolean(), base.sound),
  sendTyping: v.fallback(v.boolean(), base.sendTyping),
}), (): AccountSettings => accountDefaults())
