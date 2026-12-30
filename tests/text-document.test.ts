import { describe, expect, it } from 'vitest'
import { decodeText, readText, textBom, textFormat } from '../src/domain/text-document'

describe('text attachments', () => {
  it('accepts text MIME types and known filenames when a server sends a generic content type', () => {
    const format = (name: string, type = 'application/octet-stream') => textFormat({ kind: 'document', type, name })
    expect(format('NOTES.MD')).toBe('markdown')
    expect(format('notes', 'text/markdown; charset=UTF-8')).toBe('markdown')
    for (const name of ['app.LOG', 'settings.ini', 'config.yml', 'Dockerfile', '.gitignore', 'demo.vue', 'code.ts', 'rows.csv']) {
      expect(format(name)).toBe('text')
    }
    expect(format('rows', 'Text/Plain; charset=utf-8')).toBe('text')
    expect(format('report', 'application/problem+json')).toBe('text')
    expect(format('data', 'application/atom+xml')).toBe('text')
    expect(format('module', 'application/javascript')).toBe('text')
    for (const file of ['data.txt.zip', 'clip.bin', 'report.pdf', 'sheet.xlsx', 'page.html.exe']) expect(format(file)).toBeUndefined()
    expect(textFormat({ kind: 'video', type: 'video/mp2t', name: 'movie.ts' })).toBeUndefined()
  })

  it('uses a BOM for either UTF-16 byte order and respects explicit legacy decoding', () => {
    const utf8 = new TextEncoder().encode('\uFEFFПривет!')
    expect(textBom(utf8)).toBe('utf-8')
    expect(decodeText(utf8, 'windows-1251', false)).toEqual({ kind: 'text', text: 'Привет!' })
    for (const bytes of [[255, 254, 47, 4], [254, 255, 4, 47]]) {
      expect(decodeText(Uint8Array.from(bytes), 'utf-8', false)).toEqual({ kind: 'text', text: 'Я' })
    }
    const legacy = Uint8Array.of(207, 240, 232, 226, 229, 242)
    expect(decodeText(legacy, 'utf-8', false).kind).toBe('encoding')
    expect(decodeText(legacy, 'windows-1251', false)).toEqual({ kind: 'text', text: 'Привет' })
    expect(decodeText(legacy, 'utf-8', false).kind).toBe('encoding')
  })

  it('automatically reads Cyrillic Windows-1251 while leaving ambiguous bytes for an explicit choice', () => {
    const old = Uint8Array.of(207, 240, 232, 226, 229, 242, 59, 49)
    expect(readText(old, false)).toEqual({ encoding: 'windows-1251', content: { kind: 'text', text: 'Привет;1' } })
    expect(readText(old, false, 'utf-8').content.kind).toBe('encoding')
    expect(readText(new TextEncoder().encode('Иван Иванов'), false).encoding).toBe('utf-8')
    for (const raw of [[0xdf], [99, 97, 102, 233], [0xfe, 0xee, 0xe0, 0xee], [1, ...old]]) {
      expect(readText(Uint8Array.from(raw), false).content.kind).toBe('encoding')
    }
    expect(readText(Uint8Array.of(0xdf), false, 'windows-1251').content).toEqual({ kind: 'text', text: 'Я' })
    expect(readText(Uint8Array.of(0, ...old), false).content.kind).toBe('invalid')
  })

  it('omits cut code points only at the preview boundary and rejects binary content', () => {
    const prefix = new TextEncoder().encode('abc🚀').subarray(0, 6)
    expect(decodeText(prefix, 'utf-8', true)).toEqual({ kind: 'text', text: 'abc' })
    expect(decodeText(prefix, 'utf-8', false).kind).toBe('encoding')
    const truncated = Uint8Array.of(255, 254, 65, 0, 0x3d, 0xd8)
    expect(decodeText(truncated, 'utf-8', true)).toEqual({ kind: 'text', text: 'A' })
    expect(decodeText(truncated, 'utf-8', false).kind).toBe('invalid')
    expect(decodeText(Uint8Array.of(97, 0, 98), 'windows-1251', false).kind).toBe('invalid')
    expect(decodeText(Uint8Array.of(0, 0xff), 'utf-8', false).kind).toBe('invalid')
  })
})
