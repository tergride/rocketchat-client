import { spans, type Span } from '../domain/markup'
import { externalLink } from '../domain/urls'
import { array, object, string, type Json } from './json'

function inlineText(source: unknown): string {
  return array(source).slice(0, 1000).map(object).map(item => {
    const text = string(item.text)
    const style = object(item.style)
    let label = text
    if (item.type === 'emoji') return string(item.unicode) || ':' + string(item.name) + ':'
    if (item.type === 'user') return '@' + string(item.user_id)
    if (item.type === 'channel') return '#' + string(item.channel_id)
    if (item.type === 'broadcast') return item.range === 'here' ? '@here' : '@all'
    if (item.type === 'date' && Number.isSafeInteger(item.timestamp)) return '<t:' + item.timestamp + '>'
    if (item.type === 'link' || item.type === 'citation') {
      const url = externalLink(string(item.url))
      if (url) label = text ? '[' + text + '](' + url + ')' : url
    }
    if (style.code === true) return '`' + label + '`'
    if (style.bold === true) label = '*' + label + '*'
    if (style.italic === true) label = '_' + label + '_'
    if (style.strike === true) label = '~' + label + '~'
    return label
  }).join('')
}

export function richLabel(value: unknown) {
  const block = object(value)
  if (block.type !== 'rich_text') return ''
  return array(block.elements).slice(0, 200).map(object).map(row => {
    if (row.type === 'rich_text_list') {
      const depth = typeof row.indent === 'number' && row.indent > 0 ? Math.min(8, row.indent) : 0
      return array(row.elements).slice(0, 500).map((part, i) =>
        '  '.repeat(depth) + (row.style === 'ordered' ? (i + 1) + '. ' : '- ') + inlineText(object(part).elements)).join('\n')
    }
    const text = inlineText(row.elements)
    if (row.type === 'rich_text_quote') return text.split('\n').map(line => '> ' + line).join('\n')
    if (row.type === 'rich_text_preformatted') return '```\n' + text + '\n```'
    return text
  }).join('\n').slice(0, 32768)
}

function inline(parts: Span[], style?: Record<string, true>): Json[] {
  return parts.flatMap((part): Json[] => {
    if (part.children) {
      const key = part.type === 'strong' ? 'bold' : part.type === 'del' ? 'strike' : 'italic'
      return inline(part.children, { ...style, [key]: true })
    }
    if (part.type === 'link') return [{ type: 'link', url: part.href, text: part.value, style }]
    if (part.type === 'code') return [{ type: 'text', text: part.value, style: { ...style, code: true } }]
    if (part.type === 'mention' && ['@here', '@all'].includes(part.value)) {
      return [{ type: 'broadcast', range: part.value === '@here' ? 'here' : 'channel' }]
    }
    if (part.type !== 'text' || !part.value.includes(':')) return [{ type: 'text', text: part.value, style }]
    return part.value.split(/(:[\p{L}\p{N}_+.-]{1,96}:)/u).filter(Boolean).map(segment =>
      /^:[\p{L}\p{N}_+.-]{1,96}:$/u.test(segment)
        ? { type: 'emoji', name: segment.slice(1, -1) } : { type: 'text', text: segment, style })
  })
}

export function richValue(value: string) {
  const elements: Json[] = []
  const lines = value.split(/\r?\n/)
  let list: { type: 'rich_text_list'; style: string; indent?: number; elements: Json[] } | undefined
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (line.startsWith('```')) {
      list = undefined
      const code: string[] = []
      while (++i < lines.length && !lines[i]!.startsWith('```')) code.push(lines[i]!)
      elements.push({ type: 'rich_text_preformatted', elements: [{ type: 'text', text: code.join('\n') }] })
      continue
    }
    const item = /^([ \t]*)([-+*]|\d{1,9}\.)[ \t]+/.exec(line)
    const quote = line.startsWith('> ')
    const heading = /^#{1,6}\s+/.exec(line)
    const content = line.slice(item?.[0].length ?? heading?.[0].length ?? (quote ? 2 : 0))
    const row = { type: quote ? 'rich_text_quote' : 'rich_text_section',
      elements: inline(spans(content, '', { useEmojis: false }), heading ? { bold: true } : undefined) }
    if (!item) {
      list = undefined
      elements.push(row)
      continue
    }
    const style = item[2]!.endsWith('.') ? 'ordered' : 'bullet'
    const indent = Math.min(8, Math.floor(item[1]!.length / 2)) || undefined
    if (!list || list.style !== style || list.indent !== indent) {
      list = { type: 'rich_text_list', style, indent, elements: [] }
      elements.push(list)
    }
    list.elements.push(row)
  }
  return { type: 'rich_text', elements }
}
