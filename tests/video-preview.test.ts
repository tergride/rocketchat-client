import { expect, test } from 'vitest'
import { assetPath, videoPoster } from '../src/domain/urls'

test('FOSS previews use the original server and upload, without credentials or inferred external URLs', () => {
  const server = { url: 'https://example.test/rc', build: '9.1.0-r22' }
  const file = { kind: 'video' as const, id: 'one', url: server.url + '/file-upload/one/a.webm?rc_token=sample' }
  expect(videoPoster(server, file)).toBe('/video-preview/one/a.webm')
  expect(assetPath(server.url, '/video-preview/one/a.webm')).toBe('/video-preview/one/a.webm')
  expect(videoPoster({ ...server, build: '9.1.0-r21' }, file)).toBeUndefined()
  expect(videoPoster({ ...server, build: undefined }, file)).toBeUndefined()
  expect(videoPoster(server, { ...file, encryption: { key: {}, hash: '', iv: '' } })).toBeUndefined()
  for (const url of ['//elsewhere.test/file-upload/one/a', 'https://external.test/file-upload/one/a',
    '/file-upload/two/name', '/file-upload/one/..', '/file-upload/one/a%2Fb', '/avatar/one/a']) {
    expect(videoPoster(server, { ...file, url })).toBeUndefined()
  }
})
