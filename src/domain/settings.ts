import type { MediaKind } from './model'

export const MB = 1024 ** 2
export const day = 86400000
export const mediaNames: Record<MediaKind, string> = {
  thumbnail: 'Миниатюры', image: 'Изображения и GIF', video: 'Видео', audio: 'Аудио', document: 'Документы',
}
export const mediaTypes = Object.keys(mediaNames) as MediaKind[]
export type Network = 'desktop' | 'wifi' | 'cellular' | 'roaming'
export type Rules = Record<MediaKind, number>
export type Mode = 'full' | 'sender' | 'private'

export interface Preferences {
  theme: 'light' | 'dark' | 'system'
  dense: boolean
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
  notifications: boolean
  mode: Mode
  locked: 'same' | 'sender' | 'private' | 'hidden'
  background: boolean
  sound: boolean
  sendTyping: boolean
}

export const accountDefaults = (): AccountSettings => ({
  notifications: true, mode: 'full', locked: 'same', background: false, sound: true, sendTyping: true,
})

export const android = typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent)

export function defaults(mobile = android): Preferences {
  return {
    theme: 'system', dense: false, closeToTray: false, enterToSend: !mobile, showPreviews: true,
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

export function network(): Network {
  if (!android) return 'desktop'
  const connection = (navigator as Navigator & { connection?: { type?: string; roaming?: boolean } }).connection
  if (connection?.type === 'wifi' || connection?.type === 'ethernet') return 'wifi'
  return connection?.type === 'cellular' && connection.roaming === false ? 'cellular' : 'roaming'
}

export function notificationText(settings: AccountSettings, room: string, sender: string, text: string, locked: boolean) {
  if (locked && settings.locked === 'hidden') return null
  const mode = locked && settings.locked !== 'same' ? settings.locked : settings.mode
  const hidden = mode === 'private' || settings.mode === 'private'
  const label = [...new Set([sender.trim(), room.trim()].filter(Boolean))].join(' · ')
  return {
    title: hidden || !label ? 'Rocket.Chat Client' : label.slice(0, 180),
    body: !hidden && mode === 'full' && text ? text.slice(0, 240) : 'Новое сообщение',
  }
}

export function sizeLabel(bytes: number) {
  if (bytes < 1024) return `${bytes} Б`
  const power = Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024)))
  return `${(bytes / 1024 ** power).toLocaleString('ru', { maximumFractionDigits: 1 })} ${['Б', 'КБ', 'МБ', 'ГБ'][power]}`
}
