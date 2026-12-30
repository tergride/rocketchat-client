import { afterEach, expect, test } from 'vitest'
import { catalogs } from '../src/i18n/catalog'
import { i18n, language, quantity, resolveLanguage, storedText, t } from '../src/i18n'
import { preferences } from '../src/storage/preferences'
import { fullTime, participants, previewLabel, replies, roomExcerpt, sizeLabel } from '../src/ui/shared/format'
import { preview, roomPreview } from '../src/domain/history'
import { message, room, user } from './fixtures'

afterEach(() => { language.value = 'en' })

function entries(groups: Record<string, Record<string, string>>) {
  return Object.fromEntries(Object.entries(groups).flatMap(([group, labels]) =>
    Object.entries(labels).map(([id, value]) => [group + '.' + id, value])))
}

function params(text: string) {
  return [...new Set(text.match(/\{\w+\}/g) ?? [])].sort()
}

test('both local catalogs cover the same keys, parameters and plural variants without fallback', () => {
  const en = entries(catalogs.en)
  const ru = entries(catalogs.ru)
  expect(Object.keys(en).sort()).toEqual(Object.keys(ru).sort())
  for (const [key, english] of Object.entries(en)) {
    const expected = params(english)
    for (const locale of ['en', 'ru'] as const) {
      const value = (locale === 'en' ? en : ru)[key]!
      const variants = value.split('|')
      const plural = ['common.participants', 'common.replies', 'chat.toLatestCount'].includes(key)
      expect(variants, key).toHaveLength(plural ? locale === 'ru' ? 3 : 2 : 1)
      for (const part of variants) {
        expect(part.trim(), key).not.toBe('')
        expect(params(part), key).toEqual(expected)
      }
      const values = Object.fromEntries(expected.map(name => [name.slice(1, -1), 2]))
      const rendered = i18n.global.t(key, values, { locale })
      expect(rendered, key).not.toBe(key)
      expect(rendered, key).not.toMatch(/\{\w+\}/)
    }
  }
})

test('old and invalid preferences resolve safely and explicit preferences override the device', () => {
  expect(preferences({ version: 1, theme: 'dark' })).toMatchObject({ language: 'system', theme: 'dark' })
  expect(preferences({ language: 'de', dense: true })).toMatchObject({ language: 'system', dense: true })
  expect(resolveLanguage('system', 'ru-BY')).toBe('ru')
  expect(resolveLanguage('system', 'RU')).toBe('ru')
  expect(resolveLanguage('system', 'en-GB')).toBe('en')
  expect(resolveLanguage('system', 'fr-FR')).toBe('en')
  expect(resolveLanguage('system', '')).toBe('en')
  expect(resolveLanguage('ru', 'en-US')).toBe('ru')
  expect(resolveLanguage('en', 'ru-RU')).toBe('en')
})

test('dates, units and grammatical forms follow the active language', () => {
  const time = new Date(2025, 0, 9, 16, 3).getTime()
  language.value = 'ru'
  expect(fullTime(time)).toContain('января')
  expect([0, 1, 2, 5, 11, 21, 22, 111].map(replies)).toEqual([
    '0 ответов', '1 ответ', '2 ответа', '5 ответов', '11 ответов', '21 ответ', '22 ответа', '111 ответов',
  ])
  expect(quantity('chat.toLatestCount', 22)).toContain('22 новых сообщения')
  expect(quantity('chat.toLatestCount', 11)).toContain('11 новых сообщений')
  expect(participants(2)).toBe('2 участника')
  expect(sizeLabel(1536)).toBe('1,5 КБ')
  language.value = 'en'
  expect(fullTime(time)).toContain('January')
  expect([0, 1, 2, 21].map(replies)).toEqual(['0 replies', '1 reply', '2 replies', '21 replies'])
  expect(quantity('chat.toLatestCount', 1)).toContain('1 new message')
  expect(participants(1)).toBe('1 member')
  expect(sizeLabel(1536)).toBe('1.5 KB')
})

test('system events and old queue errors translate without interpreting authored text as keys', () => {
  const event = preview(message('event', { system: 'events.joined' }))
  const hidden = preview(message('private', { encrypted: true, text: 'secret' }))
  expect(previewLabel(event)).toBe('joined the room')
  expect(previewLabel(hidden)).toBe('Encrypted message')
  expect(storedText('присоединился к комнате')).toBe('joined the room')
  expect(storedText('Сервер запретил это действие.')).toBe('The server denied this action.')
  expect(previewLabel(preview(message('one', { text: 'Сервер запретил это действие.' })))).toBe('Сервер запретил это действие.')
  expect(previewLabel(preview(message('two', { text: 'common.close' })))).toBe('common.close')
  expect(t('chat.writeIn', { room: 'A @ B | {C}' })).toBe('Message #A @ B | {C}')
  language.value = 'ru'
  expect(previewLabel(event)).toBe('присоединился к комнате')
  expect(previewLabel(hidden)).toBe('Зашифрованное сообщение')
})

test('chat excerpts use message markup, sender identity and the language and emoji preferences of the viewer', () => {
  const view = { useEmojis: true, convertAsciiEmoji: true }
  const last = roomPreview(message('m', { text: '**Hello** :heart_eyes:' }))
  const chat = room('general', last)
  expect(roomExcerpt(chat, user.id, view)).toBe('You: Hello 😍')
  language.value = 'ru'
  expect(roomExcerpt(chat, user.id, view)).toBe('Вы: Hello 😍')
  expect(roomExcerpt(chat, 'other', view)).toBe('Алиса: Hello 😍')
  const direct = room('direct', { ...last, type: 'd' })
  expect(roomExcerpt(direct, user.id, view)).toBe('Вы: Hello 😍')
  expect(roomExcerpt(direct, 'other', { ...view, useEmojis: false })).toBe('Hello :heart_eyes:')
  direct.directMembers = ['alice', 'bob', 'claire']
  expect(roomExcerpt(direct, 'other', view)).toBe('Алиса: Hello 😍')
})

test('filenames are literal, hidden excerpts and cleared history retain no sender or content', () => {
  const view = { useEmojis: true, convertAsciiEmoji: false }
  const file = message('file', {
    text: '', attachments: [{ name: '__draft__.md', type: 'text/markdown', kind: 'document', size: 3, url: '/file' }],
  })
  const chat = room('general', roomPreview(file))
  expect(roomExcerpt(chat, user.id, view)).toBe('You: __draft__.md')
  for (const hidden of [roomPreview(file, true), roomPreview({ ...file, encrypted: true })]) {
    Object.assign(chat, hidden)
    expect(roomExcerpt(chat, user.id, view)).toBe('Encrypted message')
    expect(chat.lastAuthorId).toBeUndefined()
    expect(chat.lastAuthor).toBeUndefined()
  }
  Object.assign(chat, roomPreview())
  expect(roomExcerpt(chat, user.id, view)).toBe('')
})
