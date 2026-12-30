import { describe, expect, it } from 'vitest'
import { formatSearch, localSearch, parseSearch, validSearch } from '../src/domain/search'
import { decodeMessage } from '../src/rocket/decode'
import { message, user } from './fixtures'

describe('in-room search filters', () => {
  it('round-trips aliases, multi-word fields and multiple authors without converting literal text', () => {
    const input = parseSearch('тест from:alice has:link from:bob mention:joe file-title:"July 2" has:map label:blue has:pin order:asc')
    expect(input).toMatchObject({ from: 'alice, bob', text: 'тест', title: 'July 2', ascending: true })
    expect(parseSearch(formatSearch(input))).toEqual(input)
    expect(parseSearch('ref:123 https://example.test/from:abc has:audio on:30.02.2025').text)
      .toBe('ref:123 https://example.test/from:abc has:audio on:30.02.2025')
    expect(formatSearch({ ...parseSearch(''), from: 'me, @alice,alice' })).toBe('from:me from:alice')
    expect(validSearch({ ...input, from: 'user:invalid' })).toBe(false)
    expect(validSearch({ ...input, description: 'wrong"quote' })).toBe(false)
  })

  it('keeps the server date boundaries, including after the specified day and before midnight', () => {
    const matches = (query: string, time: string) => localSearch(parseSearch(query), { ...user, utcOffset: 3 })(
      message('m', { time: Date.parse(time) }))
    expect(matches('on:1-2-2025', '2025-02-01T02:59:59.999Z')).toBe(false)
    expect(matches('on:01/02/2025', '2025-02-01T03:00:00Z')).toBe(true)
    expect(matches('on:01.02.2025', '2025-02-02T03:00:00Z')).toBe(false)
    expect(matches('after:31.1.2025 before:2.2.2025', '2025-02-01T03:00:00Z')).toBe(true)
    expect(matches('before:2.2.2025', '2025-02-02T03:00:00.001Z')).toBe(false)
    expect(validSearch(parseSearch('after:31.1.2025 before:1.2.2025'))).toBe(false)
  })

  it('combines exact account identity, server metadata and attachment fields', () => {
    const decoded = decodeMessage({
      _id: 'm', rid: 'r', u: { _id: user.id, username: user.username }, ts: 1000, msg: 'Летний план',
      starred: [{ _id: user.id }], pinned: true, urls: [{ url: 'https://example.test' }],
      mentions: [{ username: 'joe' }], location: { type: 'Point', coordinates: [33, 53] },
      file: { _id: 'a', name: 'summer.jpg', type: 'image/jpeg' },
      attachments: [{ title: 'summer.jpg', title_link: '/file-upload/a/summer.jpg', image_url: '/file-upload/a/summer.jpg',
        description: 'Вид с реки', labels: ['water', 'view'] }],
    }, user.id)
    const criteria = parseSearch('план from:me is:pinned has:star has:url has:map mention:joe file-title:summer file-desc:"с реки" label:water')
    expect(localSearch(criteria, user)(decoded)).toBe(true)
    expect(localSearch(criteria, user)({ ...decoded, starred: false })).toBe(false)
    expect(localSearch(criteria, user)({ ...decoded, author: { ...user, id: 'other' } })).toBe(false)
  })

  it('excludes removed and locked content, matches local mentions but never runs user regexes', () => {
    const protectedItem = message('a', { text: 'Привет @anna', encrypted: true, unlocked: true })
    const input = parseSearch('from:me mention:anna Привет')
    expect(localSearch(input, user)(protectedItem)).toBe(false)
    const match = localSearch(input, user, true)
    expect(match(protectedItem)).toBe(true)
    expect(match({ ...protectedItem, unlocked: false })).toBe(false)
    expect(match({ ...protectedItem, text: 'Привет `@anna`' })).toBe(false)
    expect(localSearch(parseSearch('from:me'), user)(message('rm', { eventType: 'rm' }))).toBe(false)
    expect(localSearch(parseSearch('.*'))(message())).toBe(false)
    expect(localSearch(parseSearch('sort:asc'))(message())).toBe(false)
  })
})
