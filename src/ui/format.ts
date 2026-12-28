import type { Presence } from '../domain/model'

const clock = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' })
const date = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' })
const year = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
const smallDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' })
const countForms = new Intl.PluralRules('ru')

export const timeLabel = (time?: number) => time ? clock.format(time) : ''
export const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()
export const shortTime = (time: number) => !time ? '' : sameDay(time, Date.now()) ? timeLabel(time) : smallDate.format(time)
export function dayLabel(time: number) {
  const now = new Date()
  if (sameDay(time, now.valueOf())) return 'Сегодня'
  now.setDate(now.getDate() - 1)
  if (sameDay(time, now.valueOf())) return 'Вчера'
  return (new Date(time).getFullYear() === new Date().getFullYear() ? date : year).format(time)
}
export function plural(count: number, one: string, few: string, many: string) {
  const form = countForms.select(count)
  return `${count} ${form === 'one' ? one : form === 'few' ? few : many}`
}
export const participants = (count: number) => plural(count, 'участник', 'участника', 'участников')
export const replies = (count: number) => plural(count, 'ответ', 'ответа', 'ответов')
export const presenceLabel: Record<Presence, string> = { online: 'В сети', away: 'Отошёл', busy: 'Не беспокоить', offline: 'Не в сети' }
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
