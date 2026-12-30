import type { Message, User } from './model'
import { collectMentions } from './mentions'

export interface MessageSearch {
  text: string
  from: string
  mention: string
  on: string
  before: string
  after: string
  title: string
  description: string
  label: string
  pinned: boolean
  starred: boolean
  link: boolean
  location: boolean
  ascending: boolean
}

const keywords = /(^|\s)(from|mention|has|is|after|before|sort|order|on|label|file-title|file-desc):("[^"\r\n]+"|[^\s"]+)(?=\s|$)/gi
const username = /^[a-z0-9._-]+$/i
const names = (input: string) => input.split(/[\s,]+/).filter(Boolean).map(name => name.replace(/^@/, ''))

function day(value: string) {
  const match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value)
  if (!match) return
  const iso = [match[3], match[2]!.padStart(2, '0'), match[1]!.padStart(2, '0')].join('-')
  if (Number.isFinite(Date.parse(iso)) && new Date(iso).toISOString().slice(0, 10) === iso) return iso
}

export function parseSearch(query: string): MessageSearch {
  const result: MessageSearch = {
    from: '', mention: '', on: '', before: '', after: '', text: '', title: '', description: '', label: '',
    pinned: false, starred: false, link: false, location: false, ascending: false,
  }
  result.text = query.replace(keywords, (whole: string, _space: string, key: string, value: string) => {
    const name = key.toLowerCase()
    if ((name === 'from' || name === 'mention') && username.test(value)) {
      result[name] += (result[name] ? ', ' : '') + value
    } else if (key === 'file-title' || key === 'file-desc' || key === 'label') {
      const term = value.replace(/^"|"$/g, '').trim()
      if (!term) return whole
      result[key === 'label' ? key : key === 'file-title' ? 'title' : 'description'] = term
    } else if (key === 'on' || key === 'before' || key === 'after') {
      const iso = day(value)
      if (!iso) return whole
      result[key] = iso
    } else if ((key === 'order' || key === 'sort') && /^(?:asc|desc)(?:end(?:ing)?)?$/.test(value)) {
      result.ascending = value.startsWith('asc')
    } else if (key === 'is' && value === 'pinned' || key === 'has' && value === 'pin') result.pinned = true
    else if (key === 'has' && value === 'star') result.starred = true
    else if (key === 'has' && (value === 'link' || value === 'url')) result.link = true
    else if (key === 'has' && (value === 'location' || value === 'map')) result.location = true
    else return whole
    return ''
  }).trim()
  if (result.on) result.before = result.after = ''
  return result
}

export function validSearch(input: MessageSearch) {
  return [input.from, input.mention].every(value => names(value).every(name => username.test(name))) &&
    [input.label, input.title, input.description].every(value => !/["\r\n]/.test(value)) &&
    !(input.before && input.after && Date.parse(input.before) - Date.parse(input.after) <= 86400000)
}

export function formatSearch(input: MessageSearch) {
  const parts = [input.text.trim()]
  for (const key of ['from', 'mention'] as const) {
    for (const name of new Set(names(input[key]))) parts.push(key + ':' + name)
  }
  for (const key of ['on', 'after', 'before'] as const) {
    if (input[key] && (key === 'on' || !input.on)) parts.push(key + ':' + input[key].split('-').reverse().join('.'))
  }
  for (const [key, value] of [['file-title', input.title], ['file-desc', input.description], ['label', input.label]] as const) {
    if (value.trim()) parts.push(key + ':"' + value.trim() + '"')
  }
  if (input.pinned) parts.push('is:pinned')
  if (input.starred) parts.push('has:star')
  if (input.link) parts.push('has:url')
  if (input.location) parts.push('has:location')
  if (input.ascending && parts.some(Boolean)) parts.push('sort:asc')
  return parts.filter(Boolean).join(' ')
}

export function localSearch(input: MessageSearch, user?: User, includeUnlocked = false) {
  const text = input.text.toLowerCase()
  const authors = names(input.from.toLowerCase())
  const mentions = names(input.mention.toLowerCase())
  const title = input.title.toLowerCase()
  const description = input.description.toLowerCase()
  const label = input.label.toLowerCase()
  // The Rocket.Chat parser offsets midnight by the account's UTC offset, not the device's current zone.
  const midnight = (date: string) => Date.parse(date) + Math.trunc(user?.utcOffset ?? 0) * 3600000
  const start = input.on ? midnight(input.on) : input.after ? midnight(input.after) + 86400000 : -Infinity
  const end = input.on ? start + 86400000 : input.before ? midnight(input.before) + 1 : Infinity
  const empty = !formatSearch(input)
  return (message: Message) => {
    if (empty || message.eventType === 'rm' || message.encrypted && !(includeUnlocked && message.unlocked)) return false
    if (message.time < start || message.time >= end || input.pinned && !message.pinned ||
      input.starred && !message.starred || input.location && !message.location) return false
    if (authors.length && !authors.some(name => name === 'me' ? user?.id === message.author.id :
      message.author.username.toLowerCase().includes(name))) return false
    if (text && !message.text.toLowerCase().includes(text)) return false
    if (input.link && !(message.hasLink ?? /\bhttps?:\/\/\S+/i.test(message.text))) return false
    if (mentions.length) {
      const targets = message.mentionNames ?? collectMentions(message.text)?.users
      if (!targets?.some(target => mentions.some(name => target.toLowerCase().includes(name)))) return false
    }
    if (title && !message.attachments.some(file => file.name.toLowerCase().includes(title))) return false
    if (description && !message.attachments.some(file => file.description?.toLowerCase().includes(description))) return false
    if (label && !message.attachments[0]?.labels?.some(tag => tag.toLowerCase().includes(label))) return false
    return true
  }
}
