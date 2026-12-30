import { concealSpoilers } from '@/domain/spoilers'
import { computed, ref } from 'vue'
import { language, quantity, storedText, t } from '@/i18n'
import type { ChatPreferences } from '@/domain/chat-preferences'
import { spans } from '@/domain/markup'
import type { MediaKind, Presence, Room } from '@/domain/model'

export const clockFormat = ref<'auto' | 'h12' | 'h23'>('auto')

const formatters = computed(() => {
  const hourCycle = clockFormat.value === 'auto' ? undefined : clockFormat.value
  const locale = language.value === 'ru' ? 'ru-RU' : 'en-US'
  return {
    full: new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'medium', hourCycle }),
    utc: new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle, timeZone: 'UTC' }),
    clock: new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle }),
    date: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }),
    year: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }),
    short: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }),
    size: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }),
  }
})

export function offsetLabel(hours: number) {
  const minutes = Math.round(Math.abs(hours) * 60)
  return `UTC${hours < 0 ? '-' : '+'}${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

export const localClock = (time: number, hours: number) => formatters.value.utc.format(time + hours * 3600000)
export const fullTime = (time: number) => formatters.value.full.format(time)
export const timeLabel = (time?: number) => time ? formatters.value.clock.format(time) : ''
export const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()
export const shortTime = (time: number) => !time ? '' : sameDay(time, Date.now()) ? timeLabel(time) : formatters.value.short.format(time)
export function dayLabel(time: number) {
  const now = new Date()
  if (sameDay(time, now.valueOf())) return t('common.today')
  now.setDate(now.getDate() - 1)
  if (sameDay(time, now.valueOf())) return t('common.yesterday')
  return (new Date(time).getFullYear() === new Date().getFullYear() ? formatters.value.date : formatters.value.year).format(time)
}

export function sizeLabel(bytes: number) {
  const units = ['common.byte', 'common.kb', 'common.mb', 'common.gb'] as const
  const power = bytes < 1024 ? 0 : Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024)))
  return `${formatters.value.size.format(bytes / 1024 ** power)} ${t(units[power]!)}`
}

export const participants = (count: number) => quantity('common.participants', count)
export const replies = (count: number) => quantity('common.replies', count)
export const previewLabel = (value: Room['lastText']) => typeof value === 'string' ? value : storedText(value.key)

export function roomExcerpt(room: Room, self: string, preferences: Pick<ChatPreferences, 'useEmojis' | 'convertAsciiEmoji'>) {
  if (!room.lastText) return ''
  if (room.encrypted) return t('common.encrypted')
  const raw = concealSpoilers(previewLabel(room.lastText))
  const text = room.lastIsText && typeof room.lastText === 'string'
    ? spans(raw, t('common.quote'), preferences).map(part => part.value).join('') : raw
  const author = room.lastAuthorId === self ? t('rooms.you')
    : room.type !== 'd' || room.directMembers ? room.lastAuthor : undefined
  return author ? author + ': ' + text : text
}

export const presenceLabel = computed<Record<Presence, string>>(() => ({
  online: t('common.online'), away: t('common.away'), busy: t('common.busy'), offline: t('common.offline'),
}))
export const mediaNames = computed<Record<MediaKind, string>>(() => ({
  thumbnail: t('storage.thumbnail'), image: t('storage.image'), video: t('storage.video'),
  audio: t('storage.audio'), document: t('storage.document'),
}))

export function initials(name: string) {
  const words = name.trim().split(/\s+/)
  return ((words[0]?.[0] ?? '?') + (words.length > 1 ? words.at(-1)?.[0] ?? '' : '')).toLocaleUpperCase()
}

const avatarColors = [
  'var(--avatar-1)', 'var(--avatar-2)', 'var(--avatar-3)', 'var(--avatar-4)',
  'var(--avatar-5)', 'var(--avatar-6)', 'var(--avatar-7)',
]

export function colorFor(name: string) {
  let index = 0
  for (const letter of name) index = (index * 31 + letter.charCodeAt(0)) % avatarColors.length
  return avatarColors[index]!
}

export function roleLabel(role: string) {
  if (role === 'owner') return t('rooms.owner')
  if (role === 'moderator') return t('rooms.moderator')
  if (role === 'leader') return t('rooms.leader')
  return role
}
