import { expect, it, vi } from 'vitest'
import { Announcements, personalAnnouncements } from '../src/rocket/announcements'
import { decodeEvent } from '../src/rocket/realtime'

it('treats server versions as notices, skips read entries and keeps unusable destinations out', () => {
  const update = { id: 'versionUpdate-9_1_0', title: 'Update_your_RocketChat', text: 'New_version_available_(s)',
    textArguments: ['9.1.0'], link: 'data:text/plain,notice', modifiers: ['danger'] }
  const items = personalAnnouncements({ update, another: { ...update, id: 'read', read: true }, invalid: { ...update, id: 'a.b' } })
  expect(items).toHaveLength(1)
  expect(items[0]).toMatchObject({ version: '9.1.0', warning: true, link: '' })
  const frame = { collection: 'stream-notify-user', fields: { eventName: 'a/banners', args: [{}] } }
  expect(decodeEvent(frame, 'b', undefined)).toBeUndefined()
  expect(decodeEvent(frame, 'a', undefined)).toEqual({ kind: 'announcements' })
})

it('only opens a server form from its source account and never acknowledges on close', async () => {
  const view = { title: 'Info', id: 'm', submit: 'OK', blocks: [{ type: 'section', text: { text: 'info' } }] }
  const get = vi.fn(async () => ({ banners: [{ _id: 'info', surface: 'modal', view, dictionary: { en: { info: 'News' } } }] }))
  const post = vi.fn()
  const a = new Announcements({ get, post })
  const b = new Announcements({ get, post })
  const [item] = await a.list(true)
  expect(get).toHaveBeenCalledWith('banners', { platform: 'mobile' })
  expect(() => b.open(item!, 'ru')).toThrow()
  await expect(b.dismiss(item!)).rejects.toMatchObject({ reason: 'missing' })
  const form = a.open(item!, 'ru')
  expect(form).toMatchObject([{ body: 'News' }])
  expect(post).not.toHaveBeenCalled()
  await a.dismiss(item!)
  expect(post).toHaveBeenCalledWith('banners.dismiss', { bannerId: 'info' })
  expect(() => a.open(item!, 'en')).toThrow()
})
