import { concealSpoilers } from './spoilers'
import type { LanguagePreference } from '../i18n/catalog'
import type { MediaKind, ThreadFilter } from './model'

export const themes = ['system', 'dark', 'light', 'graphite', 'mist'] as const
export const MB = 1024 ** 2
export const day = 86400000
export const mediaTypes = ['thumbnail', 'image', 'video', 'audio', 'document'] as const satisfies readonly MediaKind[]
export type Network = 'desktop' | 'wifi' | 'cellular' | 'roaming'
export type Rules = Record<MediaKind, number>
export type Mode = 'full' | 'sender' | 'private'

export interface Preferences {
  language: LanguagePreference
  theme: typeof themes[number]
  motion: 'system' | 'reduce' | 'full'
  scale: 90 | 100 | 110 | 125 | 150
  clock: 'auto' | 'h12' | 'h23'
  roleLabels: boolean
  dense: boolean
  autoUpdates: boolean
  betaUpdates: boolean
  closeToTray: boolean
  enterToSend: boolean
  showPreviews: boolean
  historyMB: number
  historyDays: number
  mediaMB: number
  mediaDays: number
  outboxMB: number
  loading: Record<Network, Rules>
}

export interface AccountSettings {
  emojiTone: number
  threadFilter: ThreadFilter
  roomGrouping: 'kind' | 'activity' | 'all'
  alphabetical: boolean
  sectionOrder: Record<string, 'name' | 'recent'>
  foldedSections: string[]
  notifications: boolean
  mode: Mode
  locked: 'same' | 'sender' | 'private' | 'hidden'
  background: boolean
  sound: boolean
  sendTyping: boolean
}

export const accountDefaults = (): AccountSettings => ({
  emojiTone: 0, threadFilter: 'all', roomGrouping: 'kind', alphabetical: false, sectionOrder: {}, foldedSections: [],
  notifications: true, mode: 'full', locked: 'same', background: false, sound: true, sendTyping: true,
})

export function defaults(mobile = false): Preferences {
  return {
    autoUpdates: true, betaUpdates: false, scale: 100, clock: 'auto', roleLabels: true,
    language: 'system', theme: 'system', motion: 'system', dense: false, closeToTray: false, enterToSend: !mobile, showPreviews: true,
    historyMB: mobile ? 500 : 2048, historyDays: mobile ? 180 : 0,
    mediaMB: mobile ? 1024 : 5120, mediaDays: mobile ? 30 : 90, outboxMB: mobile ? 500 : 2048,
    loading: {
      desktop: { thumbnail: -1, image: 10, video: 0, audio: 5, document: 0 },
      wifi: { thumbnail: -1, image: 5, video: 0, audio: 5, document: 0 },
      cellular: { thumbnail: -1, image: 1, video: 0, audio: 1, document: 0 },
      roaming: { thumbnail: 0, image: 0, video: 0, audio: 0, document: 0 },
    },
  }
}

export function canDownload(rules: Rules, kind: MediaKind, size: number): boolean {
  const limit = rules[kind]
  return limit === -1 || size > 0 && size <= limit * MB
}

export function notificationText(settings: AccountSettings, room: string, sender: string, text: string, locked: boolean, fallback: string) {
  if (locked && settings.locked === 'hidden') return null
  const mode = locked && settings.locked !== 'same' ? settings.locked : settings.mode
  const hidden = mode === 'private' || settings.mode === 'private'
  const label = [...new Set([sender.trim(), room.trim()].filter(Boolean))].join(' · ')
  return {
    title: hidden || !label ? 'Rocket.Chat Client' : label.slice(0, 180),
    body: !hidden && mode === 'full' && text ? concealSpoilers(text).slice(0, 240) : fallback,
  }
}
