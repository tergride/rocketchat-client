import { expect, test } from 'vitest'
import type { Attachment } from '../src/domain/model'
import { collectRemovedFiles, galleryImages, olderImages } from '../src/domain/gallery'
import { message } from './fixtures'

function image(id: string): Attachment {
  return { id, kind: 'image', url: '/file-upload/' + id, name: id + '.gif', size: 12, type: 'image/gif' }
}

test('earlier images follow the selected image, including a panel outside the loaded messages', () => {
  const [first, second, current, last] = [image('a'), image('b'), image('c'), image('d')] as const
  const messages = [message('m1', { attachments: [first] }), message('m2', { attachments: [second, current, last] })]
  expect(olderImages(current, messages)).toEqual([second, first])
  expect(olderImages(current, [], [last, current, second, first])).toEqual([second, first])
  expect(olderImages(image('other'), messages)).toEqual([])
})

test('repeated anchors, deleted attachments and non-image uploads cannot reappear during paging', () => {
  const [a, b, c] = [image('a'), image('b'), image('c')] as const
  const removed = new Set<string>()
  collectRemovedFiles(removed, [message('m1', { removedFiles: ['b'] })],
    [message('m1', { attachments: [a, b] }), message('m2', { attachments: [c] })])
  const other = { ...image('x'), kind: 'document' as const }
  expect(galleryImages([a, b, a, other, c, { ...a, id: undefined }], removed)).toEqual([a])
})
