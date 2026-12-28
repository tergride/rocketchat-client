import { describe, expect, it } from 'vitest'
import { assetPath, externalLink, messageUrl, roomLink, serverUrl, socketUrl } from '../src/domain/urls'
import { spans } from '../src/domain/markup'
import { room } from './fixtures'

describe('workspace boundary', () => {
  const base = 'https://work.example.invalid/rocket'
  it('keeps path prefixes in REST, DDP and room routes, including Unicode names', () => {
    expect(serverUrl(' work.example.invalid/rocket/ ')).toBe(base)
    expect(socketUrl(base)).toBe('wss://work.example.invalid/rocket/websocket')
    const privateRoom = room('id', { name: 'общий', type: 'p' })
    expect(roomLink(base, messageUrl(base, privateRoom, 'mid'))).toEqual({ type: 'p', name: 'общий', id: 'mid' })
    expect(messageUrl(base, room('rid', { name: 'person', type: 'd' }), 'mid')).toBe(base + '/direct/rid?msg=mid')
    expect(roomLink(base, base + '2/group/name?msg=mid')).toBeUndefined()
    expect(roomLink(base, 'https://other.invalid/rocket/channel/name?msg=mid')).toBeUndefined()
    expect(() => roomLink(base, base + '/group/a%2Fb')).toThrow()
  })

  it('does not pass server credentials or external paths into a file fetch', () => {
    const path = '/file-upload/123/plain.txt'
    expect(assetPath(base, base + path + '?rc_token=example&rc_uid=example&download=1')).toBe(path + '?download=1')
    for (const unsafe of ['//example.invalid/file-upload/x', '/file-upload/../private', '/file-upload/%2e%2e/x',
      '/api/v1/me', 'https://foreign.invalid/file-upload/x', '/file-upload/%2fxxx']) {
      expect(() => assetPath(base, unsafe)).toThrow()
    }
    for (const address of ['http://example.invalid', 'https://person@example.invalid', 'https://example.invalid/?redirect=1']) {
      expect(() => serverUrl(address)).toThrow()
    }
    expect(serverUrl('http://127.0.0.1:3100')).toBe('http://127.0.0.1:3100')
  })

  it('treats markup and non-web URLs as text and leaves links to quotes visible', () => {
    expect(externalLink('javascript:void(0)')).toBe('')
    expect(externalLink('https://person@example.invalid')).toBe('')
    const data = spans('[ ](' + base + '/group/group?msg=42) [text](file:///a) <b>текст</b>', 'Цитата')
    expect(data.filter(s => s.type === 'link')).toEqual([{ type: 'link', value: 'Цитата', href: base + '/group/group?msg=42' }])
    expect(data.at(-1)?.value).toContain('<b>текст</b>')
  })
})
