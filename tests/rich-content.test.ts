import { expect, test } from 'vitest'
import { spans } from '../src/domain/markup'
import { concealSpoilers } from '../src/domain/spoilers'
import { decodeMessage } from '../src/rocket/decode'
import { decodePreferences } from '../src/rocket/preferences'

test('hides spoilers in excerpts and parses their markup only as content', () => {
  expect(concealSpoilers('x ||secret|| y ||cut')).toBe('x ••• y •••')
  expect(spans('||**secret**||', '')[0]).toMatchObject({ type: 'spoiler', value: '•••', children: [{ type: 'strong' }] })
  expect(spans('||\nline one\nline two\n||', '')[0]).toMatchObject({ type: 'spoiler', display: true })
  expect(spans('`||sample||`', '')[0]?.type).toBe('code')
  expect(spans('||unfinished', '')[0]?.type).toBe('text')
})

test('recognizes chat block elements and respects the color setting', () => {
  const values = spans('# Title\n- [x] done\n---\n| a | b |\n| --- | :---: |\n| x | y |\ncolor:#f60', '')
  expect(values.filter(part => part.type !== 'text').map(p => p.type)).toEqual(['heading', 'task', 'divider', 'table', 'color'])
  expect(values.find(p => p.table)?.alignment).toEqual(['left', 'center'])
  const table = spans('| a | b |\n| --- | --- |\n| x | ||hidden | content|| |', '')[0]
  expect(table?.table?.[1]?.[1]?.[0]).toMatchObject({ type: 'spoiler', value: '•••' })
  expect(spans('color:#ffaa11', '', { colors: false })[0]?.type).toBe('text')
})

test('keeps captions separate and reads encrypted pins as system messages', () => {
  const raw = { _id: 'm', rid: 'r', u: { _id: 'me' }, ts: 123, msg: 'body', groupable: false }
  const parse = (file: object, t?: string) => decodeMessage({ ...raw, attachments: [file], t }, 'me')
  expect(parse({ description: 'caption' })).toMatchObject({ text: 'body', editDescription: 'caption', groupable: false })
  expect(parse({ image_alt: 'alt' }).editDescription).toBeUndefined()
  expect(parse({ content: 'sealed' }, 'message_pinned_e2e')).toMatchObject({
    system: 'events.pinned', text: '', encrypted: true, ciphertext: 'sealed',
  })
  const defaults = { desktopNotifications: 'default', pushNotifications: 'default', emailNotificationMode: 'default' }
  expect(decodePreferences(defaults)).toMatchObject(defaults)
})
