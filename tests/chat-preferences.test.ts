import { expect, it, vi } from 'vitest'
import { IdlePresence } from '../src/app/sessions/idle'
import { chatDefaults, confirmHiding, hideAnswers, notificationVolume, preferencePatch } from '../src/domain/chat-preferences'
import { decodePreferences } from '../src/rocket/preferences'
import { parseTimestamp, timestampCode } from '../src/domain/timestamp'
import { spans } from '../src/domain/markup'

it('merges supported preferences over validated defaults and sends only edited fields in a section', () => {
  const values = decodePreferences({
    masterVolume: 50, notificationsSoundVolume: 75, idleTimeLimit: 59, newMessageNotification: [],
    displayAvatars: false, highlights: [false, 'first', 'first', 'second', 'x'.repeat(257)], pushNotifications: 'invalid',
  })
  expect(values).toMatchObject({
    idleTimeLimit: 300, displayAvatars: false, pushNotifications: 'all', highlights: ['first', 'second'], newMessageNotification: 'chime',
  })
  expect(notificationVolume(values)).toBe(0.375)
  expect(preferencePatch(chatDefaults, values, ['masterVolume', 'hideRoles'])).toEqual({ masterVolume: 50 })
})

it('preserves other confirmation choices and accepts serialized or account feature flags', () => {
  const other = { action: 'other', label: 'Keep' }
  const flags = [{ name: 'future', value: true }]
  const defaults = decodePreferences({ featuresPreview: JSON.stringify(flags) })
  const prefs = decodePreferences({ dontAskAgainList: [false, other, { action: 'hideRoom' }], featuresPreview: [{ name: 'bad', value: 'yes' }] }, defaults)
  expect(prefs.featuresPreview).toEqual(flags)
  expect(decodePreferences({ featuresPreview: [] }, defaults).featuresPreview).toEqual([])
  expect(confirmHiding(prefs)).toBe(true)
  const hidden = { ...prefs, dontAskAgainList: hideAnswers(prefs, false, 'Hide') }
  expect(confirmHiding(hidden)).toBe(false)
  expect(hideAnswers(hidden, true, 'Hide')).toEqual([other])
  expect(hideAnswers(hidden, false, 'Hide')).toEqual(hidden.dontAskAgainList)
})

it('announces automatic presence only on activity transitions and reconnects', () => {
  vi.useFakeTimers()
  try {
    const preferences = { ...chatDefaults, idleTimeLimit: 60 }
    const report = vi.fn()
    const idle = new IdlePresence(() => preferences, report)
    idle.connection(true)
    vi.advanceTimersByTime(59000)
    idle.activity()
    vi.advanceTimersByTime(59000)
    expect(report).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    idle.connection(false)
    idle.connection(true)
    idle.activity()
    idle.activity()
    vi.advanceTimersByTime(60000)
    preferences.enableAutoAway = false
    idle.schedule()
    vi.advanceTimersByTime(60000)
    expect(report.mock.calls).toEqual([[true], [true], [false], [true], [false]])
    expect(vi.getTimerCount()).toBe(0)
  } finally { vi.useRealTimers() }
})

it('parses nested message styles, bounded math, emoticons and literals independently', () => {
  const parts = spans('> *Привет _мир_ @user.*\n:joy: :) `:) :joy:` \\(x+1\\) $total$', 'quote',
    { convertAsciiEmoji: true, katex: { parenthesis: true, dollar: false } })
  expect(parts[0]?.children?.[0]?.children?.filter(p => ['em', 'mention'].includes(p.type)).map(p => p.value)).toEqual(['мир', '@user'])
  expect(parts.map(p => p.value).join('')).toContain('😂 🙂 :) :joy: x+1 $total$')
  expect(parts.filter(p => p.type === 'math')).toHaveLength(1)
  expect(spans(':joy: :)', 'quote', { convertAsciiEmoji: true, useEmojis: false }).map(p => p.value).join('')).toBe(':joy: :)')
  expect(spans('$$x$$ '.repeat(100), 'quote', { katex: { dollar: true, parenthesis: false } }).filter(p => p.type === 'math')).toHaveLength(24)
})

it('renders doubled emphasis and Rocket.Chat escapes without altering raw paths or blank pairs', () => {
  const parts = spans('__Привет :heart_eyes:__ ~~не надо~~ _ _ ~ ~ file_name_id', 'quote')
  expect(parts.filter(p => p.type === 'em' || p.type === 'del').map(p => [p.type, p.value])).toEqual([
    ['em', 'Привет 😍'], ['del', 'не надо'],
  ])
  expect(parts.map(p => p.value).join('')).toBe('Привет 😍 не надо _ _ ~ ~ file_name_id')
  const literal = spans('1\\. \\\\server\\share \\*plain* \\<t:1708551317:R> \\<br/>', 'quote')
  expect(literal.map(p => p.value).join('')).toBe('1. \\\\server\\share *plain* <t:1708551317:R> \\<br/>')
  expect(literal.every(p => p.type === 'text')).toBe(true)
})

it('accepts Rocket.Chat dates, clocks, offsets and Unix timestamps without normalizing impossible dates', () => {
  const stamp = new Date('2026-03-01T10:20:30Z')
  expect(parseTimestamp('<t:13:20:30+03:00:D>', stamp)).toEqual({ time: stamp.getTime(), format: 'D' })
  expect(parseTimestamp('<t:2026-03-01T13:20:30.000+03:00>')).toEqual({ time: stamp.getTime(), format: 't' })
  expect(parseTimestamp(timestampCode(stamp.getTime(), 'R'))).toEqual({ time: stamp.getTime(), format: 'R' })
  for (const token of ['<t:2026-02-29T10:00:00>', '<t:44:12>', '<t:12:34:Z>', '<t:0>']) expect(parseTimestamp(token)).toBeUndefined()
})
