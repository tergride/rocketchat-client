import emojibase from 'emojibase-data/en/shortcodes/emojibase.json'
import joypixels from 'emojibase-data/en/shortcodes/joypixels.json'
import { parseTimestamp, type MessageTimestamp } from './timestamp'
import { concealSpoilers } from './spoilers'
import { emoticons } from './emoticons'
import { externalLink } from './urls'

export const emoji: Record<string, string> = {
  ':+1:': '👍', ':thumbsup:': '👍', ':heart:': '❤️', ':fire:': '🔥', ':joy:': '😂', ':tada:': '🎉',
  ':eyes:': '👀', ':clap:': '👏', ':pray:': '🙏', ':rocket:': '🚀', ':white_check_mark:': '✅',
  ':smile:': '😄', ':slightly_smiling_face:': '🙂', ':grin:': '😁', ':wink:': '😉', ':laughing:': '😆',
  ':heart_eyes:': '😍', ':sunglasses:': '😎', ':thinking:': '🤔', ':wave:': '👋', ':confused:': '😕',
  ':sad:': '😞', ':cry:': '😢', ':sob:': '😭', ':scream:': '😱', ':sweat_smile:': '😅', ':blush:': '😊',
  ':ok_hand:': '👌', ':muscle:': '💪', ':sparkles:': '✨', ':bulb:': '💡', ':100:': '💯', ':coffee:': '☕',
  ':star:': '⭐', ':rainbow:': '🌈', ':sunny:': '☀️', ':pizza:': '🍕', ':cat:': '🐱', ':dog:': '🐶',
  ':flag_white:': '🏳️', ':handshake:': '🤝', ':raised_hands:': '🙌', ':v:': '✌️', ':-1:': '👎', ':x:': '❌',
}
export const commonReactions = [':+1:', ':heart:', ':fire:', ':joy:', ':tada:', ':eyes:', ':white_check_mark:', ':pray:']
const shortcodes = new Map<string, string>()
// Rocket.Chat prefers JoyPixels names when two dictionaries disagree.
for (const dataset of [emojibase, joypixels]) {
  for (const [hex, aliases] of Object.entries(dataset)) {
    const raw = String.fromCodePoint(...hex.split('-').map(part => parseInt(part, 16)))
    const glyph = /^\p{Emoji}$/u.test(raw) && !/\p{Emoji_Presentation}/u.test(raw) ? raw + '\uFE0F' : raw
    for (const alias of [aliases].flat()) shortcodes.set(':' + alias + ':', glyph)
  }
}
for (const [code, glyph] of Object.entries(emoji)) shortcodes.set(code, glyph)

export const asEmoji = (code: string) => shortcodes.get(code) ?? code

const candidates = new Map<string, string>()
const normalizeEmoji = (glyph: string) => glyph.replaceAll('\uFE0F', '')
for (const [code, glyph] of shortcodes) candidates.set(normalizeEmoji(glyph), code)
for (const [hex, aliases] of Object.entries(joypixels)) {
  const code = ':' + [aliases].flat()[0] + ':'
  const value = asEmoji(code)
  if (value !== code && normalizeEmoji(value) === normalizeEmoji(String.fromCodePoint(...hex.split('-').map(part => parseInt(part, 16))))) {
    candidates.set(normalizeEmoji(value), code)
  }
}
for (const code of commonReactions) candidates.set(normalizeEmoji(asEmoji(code)), code)

export const emojiCode = (value: string) => candidates.get(normalizeEmoji(value))

export function applySkinTone(code: string, tone: number) {
  if (!tone || !shortcodes.has(code)) return code
  const alternate = code.slice(0, -1) + '_tone' + tone + ':'
  if (shortcodes.has(alternate)) return alternate
  const glyph = normalizeEmoji(asEmoji(code))
  const first = Array.from(glyph)[0]
  if (!first || /\p{Emoji_Modifier}/u.test(glyph) || !/\p{Emoji_Modifier_Base}/u.test(first)) return code
  return candidates.get(first + String.fromCodePoint(0x1f3fa + tone) + glyph.slice(first.length)) ?? code
}


const customPattern = /(:[\p{L}\p{M}\p{N}_+.-]{1,96}:)/u
export const customCode = (code: string) => !shortcodes.has(code) && customPattern.exec(code)?.[0] === code
export const emojiParts = (text: string) => text.includes(':') ? text.split(customPattern) : [text]

export function findEmoji(value: string) {
  const query = value.trim().toLowerCase().replace(/^:|:$/g, '')
  if (!query) return []
  const matches = new Map<string, string>()
  const exact = ':' + query + ':'
  const first = shortcodes.get(exact)
  if (first) matches.set(first, exact)
  for (const [code, glyph] of shortcodes) {
    if ((code.includes(query) || glyph === query) && !matches.has(glyph)) matches.set(glyph, code)
    if (matches.size === 48) break
  }
  return [...matches.values()]
}

const clusters = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : undefined
const emojiCluster = /^(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F|[#*0-9]\uFE0F?\u20E3)/u

export function onlyEmoji(value: string) {
  if (value.length > 512) return false
  let count = 0
  for (const token of emojiParts(value)) {
    if (customCode(token) || shortcodes.has(token)) count++
    else for (const { segment } of clusters?.segment(token) ?? Array.from(token, segment => ({ segment }))) {
      if (!segment.trim()) continue
      if (!emojiCluster.test(segment) || ++count > 3) return false
    }
    if (count > 3) return false
  }
  return count > 0
}

export interface Span {
  type: 'text' | 'strong' | 'em' | 'del' | 'code' | 'pre' | 'quote' | 'mention' | 'link' | 'marker' | 'math' | 'timestamp' | 'spoiler' | 'heading' | 'divider' | 'task' | 'color' | 'table'
  value: string
  href?: string
  children?: Span[]
  level?: number
  table?: Span[][][]
  alignment?: ('left' | 'right' | 'center')[]
  language?: string
  display?: boolean
  timestamp?: MessageTimestamp
}

export interface MarkupOptions {
  colors?: boolean
  useEmojis?: boolean
  convertAsciiEmoji?: boolean
  katex?: { parenthesis: boolean; dollar: boolean }
}

const inline = new RegExp([
  /^\|\|\r?\n(?<hiddenBlock>[\s\S]+?)\r?\n\|\|[ \t]*$/u,
  /\|\|(?<hidden>(?:(?!\|\|)[^\r\n])+)\|\|/u,
  /^(?<heading>#{1,6})[ \t]+(?<headingText>[^\n]+)/u,
  /^(?<divider>---+|\*\*\*+|___+)[ \t]*$/u,
  /^(?<task>(?:[*+-]|\d{1,9}\.)[ \t]+\[[xX ]\])[ \t]+/u,
  /^(?<table>\|[^\n]+\|\r?\n\|(?:[ \t]*:?-+:?[ \t]*\|)+(?:\r?\n\|[^\n]+\|)*)$/u,
  /color:(?<color>#(?:[a-fA-F0-9]{8}|[a-fA-F0-9]{6}|[a-fA-F0-9]{3,4}))(?![\da-fA-F])/u,
  /^(?:[*+-]|\d{1,9}\.)[ \t]+/u,
  /```(?:(?<language>[\w+.#-]{0,40})\n)?(?<pre>[\s\S]*?)```|`(?<code>[^`\n]+)`/u,
  /^> (?<quote>[^\n]+)/u,
  /\[(?<caption>[^\]|\n]{1,256})\]\((?<href>https?:\/\/[^\s)]+)\)/u,
  /(?<url>https?:\/\/[^\s<>"`|]+)/u,
  /(?<stamp><t:[\dTtZDFdfR.:+-]{4,40}>)/u,
  /(?<formula>\\\([^\n]{1,2048}?\\\)|\\\[[\s\S]{1,4096}?\\\]|\$\$[^$]{1,4096}\$\$|\$[^$\n]{1,2048}\$)/u,
  /\\(?<escaped>[*_`~$#@.]|<t:[\dTtZDFdfR.:+-]{4,40}>)/u,
  /\*\*(?<bold>[^*\n]+)\*\*|\*(?<strong>[^*\n]+)\*/u,
  /(?<!\w)(?<italics>_{1,2})(?<em>(?:[^_\n]|(?<=[a-zA-Z0-9])_(?=[a-zA-Z0-9]))+)\k<italics>(?!\w)/u,
  /(?<strike>~{1,2})(?<del>[^~\n]+)\k<strike>/u,
  /(?<![\p{Letter}\d])(?<mention>[@#][\p{Letter}\d_-][\p{Letter}\d_.-]{0,127})/u,
  /(?<symbol>:[+\w-]{1,96}:)/u,
].map(rule => rule.source).join('|'), 'gmu')

function tableCells(line: string) {
  const row = line.slice(1, -1)
  const cells: string[] = []
  let start = 0
  // Paired pipes inside a spoiler belong to the cell, not to the table grid.
  for (const match of row.matchAll(/\|\|(?:(?!\|\|)[^\r\n])+\|\||\|/g)) {
    if (match[0] !== '|') continue
    cells.push(row.slice(start, match.index).trim())
    start = match.index + 1
  }
  cells.push(row.slice(start).trim())
  return cells
}

// Rendering uses a fixed set of components. A shared limit bounds work across nested emphasis and quotes.
export function spans(value: string, quoteLabel: string, options: MarkupOptions = {}): Span[] {
  let remaining = 2000
  let formulas = 24
  const renderEmoji = options.useEmojis !== false
  function parse(input: string, depth: number) {
    const values: Span[] = []
    const plain = (text: string) => {
      if (!text) return
      values.push({ type: 'text', value: renderEmoji && options.convertAsciiEmoji ? emoticons(text) : text })
    }
    let index = 0
    for (const match of input.matchAll(inline)) {
      if (--remaining < 0) break
      const whole = match[0]
      if (match.index > index) plain(input.slice(index, match.index))
      const { pre, language, code, quote, caption, href, url, bold, strong, em, del, mention, symbol, stamp, formula, escaped } = match.groups!
      index = match.index + whole.length
      const { hidden, hiddenBlock, heading, headingText, divider, task, color, table } = match.groups!
      const nested = (text: string): Span[] => depth < 6 ? parse(text, depth + 1) : [{ type: 'text', value: concealSpoilers(text) }]
      if (hidden || hiddenBlock) {
        values.push({ type: 'spoiler', value: '•••', display: !!hiddenBlock, children: nested((hiddenBlock || hidden)!) })
        continue
      }
      if (heading && headingText) {
        values.push({ type: 'heading', level: heading.length, value: headingText, children: nested(headingText) })
        continue
      }
      if (divider) { values.push({ type: 'divider', value: '' }); continue }
      if (task) { values.push({ type: 'task', value: task.endsWith('[ ]') ? '☐ ' : '☑ ' }); continue }
      if (color) {
        if (options.colors === false) plain(whole)
        else values.push({ type: 'color', value: color })
        continue
      }
      if (table) {
        const [header, rules, ...rows] = table.split(/\r?\n/).map(tableCells)
        if (!header || !rules || rules.length !== header.length || rows.some(row => row.length !== rules.length) ||
            header.length > 32 || (rows.length + 1) * header.length > remaining) {
          plain(concealSpoilers(whole))
          continue
        }
        remaining -= (rows.length + 1) * header.length
        values.push({ type: 'table', value: table, table: [header, ...rows].map(row => row.map(nested)),
          alignment: rules.map(rule => rule.endsWith(':') ? rule.startsWith(':') ? 'center' : 'right' : 'left') })
        continue
      }
      if (/^(?:[*+-]|\d{1,9}\.)[ \t]+$/.test(whole)) values.push({ type: 'marker', value: /^\d/.test(whole) ? whole : '• ' })
      else if (pre !== undefined) values.push({ type: 'pre', value: pre, language: language?.toLowerCase() || undefined })
      else if (code) values.push({ type: 'code', value: code })
      else if (escaped) values.push({ type: 'text', value: escaped })
      else if (stamp) {
        const timestamp = parseTimestamp(stamp)
        if (timestamp) values.push({ type: 'timestamp', value: stamp, timestamp })
        else plain(stamp)
      } else if (formula) {
        const dollar = formula.startsWith('$')
        const display = formula.startsWith('$$') || formula.startsWith('\\[')
        const width = dollar && !display ? 1 : 2
        if ((dollar ? options.katex?.dollar : options.katex?.parenthesis) && --formulas >= 0) {
          values.push({ type: 'math', value: formula.slice(width, -width), display })
        } else plain(formula)
      } else if (url || href) {
        const link = href || (url || '').replace(/[.,!?;:]+$/, '')
        const safe = externalLink(link)
        if (!safe) plain(whole)
        else {
          values.push({ type: 'link', value: caption?.trim() || (caption ? quoteLabel : link), href: safe })
          if (url && link.length < url.length) plain(url.slice(link.length))
        }
      } else if (quote || bold || strong || em || del) {
        const content = (quote || bold || strong || em || del)!
        if (!quote && !content.trim()) {
          plain(whole)
          continue
        }
        const type = quote ? 'quote' : em ? 'em' : del ? 'del' : 'strong'
        const children = nested(content)
        values.push({ type, value: children.map(child => child.value).join(''), children })
      } else if (mention) {
        const name = mention.replace(/\.+$/, '')
        values.push({ type: 'mention', value: name })
        plain(mention.slice(name.length))
      } else plain(symbol && renderEmoji ? asEmoji(symbol) : whole)
    }
    plain(remaining < 0 ? concealSpoilers(input.slice(index)) : input.slice(index))
    return values
  }
  return parse(value, 0)
}
