import { expect, it, vi } from 'vitest'
import { WorkspaceEmojis } from '../src/app/sessions/emoji'
import { decodeCustomEmojis } from '../src/rocket/decode'
import { customCode, emojiParts } from '../src/domain/markup'

it('accepts custom Rocket.Chat emoji names and safe aliases, never server-supplied paths', () => {
  const update = [
    { name: 'typingcat', extension: 'GIF', aliases: ['пишет', 'type-cat', '../path'], etag: 'a/b' },
    { name: '../avatar', extension: 'png' }, { name: 'script', extension: 'html' },
  ]
  const expected = [{ name: 'typingcat', aliases: ['пишет', 'type-cat'], path: '/emoji-custom/typingcat.gif?etag=a%2Fb' }]
  expect(decodeCustomEmojis({ emojis: { update, remove: [] } })).toEqual(expected)
  expect(decodeCustomEmojis({ emojis: update })).toEqual(expected)
  expect(emojiParts('Test :rip::пишет: :seven:').filter(customCode)).toEqual([':rip:', ':пишет:'])
})

it('shares custom emoji downloads and aliases only within one session', async () => {
  const customEmojis = vi.fn(async () => [{ name: 'typingcat', aliases: ['typing'], path: '/emoji-custom/typingcat.gif?etag=1' }])
  const asset = vi.fn(async () => new Blob(['image'], { type: 'image/gif' }))
  const emojis = new WorkspaceEmojis({ customEmojis, asset })
  await Promise.all([':typingcat:', ':typing:', ':missing:'].map(code => emojis.image(code)))
  expect(await emojis.search('typ')).toEqual([':typingcat:'])
  expect(customEmojis).toHaveBeenCalledTimes(1)
  expect(asset).toHaveBeenCalledTimes(1)
  emojis.stop()
  expect(await emojis.image(':typingcat:')).toBeUndefined()
  const other = new WorkspaceEmojis({ customEmojis: async () => [], asset })
  expect(await other.image(':typingcat:')).toBeUndefined()
  expect(asset).toHaveBeenCalledTimes(1)
})

it('follows renamed custom emoji by id and removes deleted entries without rewriting Unicode history', async () => {
  let entries = [{ id: 'a', name: 'typingcat', aliases: ['typing'], path: 'image' }]
  const saveRecentEmoji = vi.fn(async (_codes: string[]) => {})
  const emojis = new WorkspaceEmojis({ customEmojis: async () => entries, asset: async () => new Blob() },
    { recentEmoji: async () => [], saveRecentEmoji })
  await emojis.list()
  emojis.remember(':seven:')
  emojis.remember(':typing:')
  emojis.remember(':typingcat:')
  entries = [{ id: 'a', name: 'dancingcat', aliases: [], path: 'new' }]
  emojis.invalidate()
  await emojis.list()
  expect(emojis.recent).toEqual([':dancingcat:', ':seven:'])
  entries = [{ id: 'b', name: 'dancingcat', aliases: [], path: 'unrelated' }]
  emojis.invalidate()
  await emojis.list()
  expect(emojis.recent).toEqual([':seven:'])
  expect(saveRecentEmoji).toHaveBeenLastCalledWith([':seven:'])
  emojis.stop()
})
