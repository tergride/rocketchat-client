import type { Attachment } from './model'
import { MB } from './settings'

export type TextFormat = 'markdown' | 'text'
export type TextEncoding = 'utf-8' | 'windows-1251'
export const textPreviewLimit = 2 * MB
export const markdownPreviewLimit = 512 * 1024

const textExtensions = new Set([
  'txt', 'text', 'log', 'csv', 'tsv', 'rst', 'adoc', 'tex', 'srt', 'vtt', 'diff', 'patch',
  'json', 'jsonl', 'ndjson', 'jsonc', 'json5', 'xml', 'yaml', 'yml', 'toml', 'ini', 'env', 'conf', 'cfg',
  'properties', 'gradle', 'lock', 'gitignore', 'editorconfig', 'dockerignore', 'sql', 'graphql', 'proto',
  'html', 'htm', 'xhtml', 'css', 'scss', 'sass', 'less', 'vue', 'svelte', 'js', 'mjs', 'cjs', 'jsx',
  'ts', 'mts', 'cts', 'tsx', 'py', 'rb', 'php', 'go', 'rs', 'java', 'kt', 'kts', 'scala', 'swift', 'dart',
  'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'cs', 'lua', 'r', 'sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd',
])

export function textFormat(file: Pick<Attachment, 'name' | 'type' | 'kind'>): TextFormat | undefined {
  if (file.kind !== 'document') return
  const type = file.type.split(';', 1)[0]!.trim().toLowerCase()
  const name = file.name.toLowerCase()
  if (/\.(md|markdown|mdown|mkd|mkdn)$/.test(name) || /^text\/(?:x-)?markdown$/.test(type)) return 'markdown'
  if (type.startsWith('text/') || /^application\/(?:[\w.-]+\+)?(?:json|xml)$/.test(type) ||
    /^application\/(?:javascript|ecmascript|x-ndjson|(?:x-)?yaml|toml|sql|x-sh|x-httpd-php)$/.test(type)) return 'text'
  if (/^(readme|license|makefile|dockerfile|changelog|authors|copying)$/.test(name)) return 'text'
  const dot = name.lastIndexOf('.')
  if (dot >= 0 && textExtensions.has(name.slice(dot + 1))) return 'text'
}

export function textBom(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le'
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be'
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8'
}

export function decodeText(bytes: Uint8Array, encoding: TextEncoding, truncated: boolean) {
  const bom = textBom(bytes)
  try {
    // At the preview boundary the last code point can be incomplete.
    const text = new TextDecoder(bom ?? encoding, { fatal: true }).decode(bytes, { stream: truncated })
    if (!text.includes('\0')) return { kind: 'text', text } as const
  } catch {
    if (!bom && encoding === 'utf-8' && !bytes.includes(0)) return { kind: 'encoding' } as const
  }
  return { kind: 'invalid' } as const
}

function looksCyrillic(text: string) {
  // Western single-byte text can also decode as Windows-1251. Require recognizable groups
  // of Cyrillic letters to avoid guessing from isolated bytes.
  const first = text.search(/\P{ASCII}/u)
  if (first < 0) return false
  const sample = text.slice(Math.max(0, first - 32), first + 32768)
  let letters = 0
  let extended = 0
  for (let i = 0; i < sample.length; i++) {
    const code = sample.charCodeAt(i)
    if (code < 32 && ![9, 10, 12, 13, 27].includes(code)) return false
    if (code > 127) extended++
  }
  for (const [word] of sample.matchAll(/\p{L}+/gu)) {
    if (word.length >= 3 && /^[а-яёіїєґў]+$/iu.test(word) && /[аеёиоуыэюяієї]/iu.test(word) &&
      /[бвгджзйклмнпрстфхцчшщґў]/iu.test(word)) letters += word.length
  }
  return letters >= 4 && letters * 2 > extended
}

export function readText(bytes: Uint8Array, truncated: boolean, preferred?: TextEncoding) {
  const encoding = preferred ?? 'utf-8'
  const content = decodeText(bytes, encoding, truncated)
  if (!preferred && content.kind === 'encoding') {
    const legacy = decodeText(bytes, 'windows-1251', truncated)
    if (legacy.kind === 'text' && looksCyrillic(legacy.text)) return { encoding: 'windows-1251', content: legacy } as const
  }
  return { encoding, content } as const
}
