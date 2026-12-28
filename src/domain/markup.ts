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
export const asEmoji = (code: string) => Object.hasOwn(emoji, code) ? emoji[code]! : code

export interface Span {
  type: 'text' | 'strong' | 'em' | 'del' | 'code' | 'pre' | 'quote' | 'mention' | 'link'
  value: string
  href?: string
}

// Parse a bounded subset into text nodes. No server string becomes HTML or a component name.
const inline = /```(?:[\w+-]*\n)?([\s\S]*?)```|`([^`\n]+)`|^> ([^\n]+)|\[([^\]\n]{1,256})\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"`]+)|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|(?<!\w)_([^_\n]+)_(?!\w)|~([^~\n]+)~|(?<![\p{Letter}\d])([@#][\p{Letter}\d_.-]+)|(:[+\w-]{1,40}:)/gmu

export function spans(value: string, quoteLabel: string) {
  const values: Span[] = []
  let index = 0
  for (const match of value.matchAll(inline)) {
    if (values.length > 2000) break
    if (match.index > index) values.push({ type: 'text', value: value.slice(index, match.index) })
    const [whole, pre, code, quote, caption, href, url, bold, strong, em, del, mention, symbol] = match
    index = match.index + whole.length
    if (pre !== undefined) values.push({ type: 'pre', value: pre })
    else if (code) values.push({ type: 'code', value: code })
    else if (quote) values.push({ type: 'quote', value: quote })
    else if (url || href) {
      const link = (url || href || '').replace(/[.,!?;:]+$/, '')
      const safe = externalLink(link)
      if (!safe) values.push({ type: 'text', value: whole })
      else {
        values.push({ type: 'link', value: caption?.trim() || (caption ? quoteLabel : link), href: safe })
        if (url && link.length < url.length) values.push({ type: 'text', value: url.slice(link.length) })
      }
    } else if (bold || strong) values.push({ type: 'strong', value: (bold || strong)! })
    else if (em) values.push({ type: 'em', value: em })
    else if (del) values.push({ type: 'del', value: del })
    else if (mention) values.push({ type: 'mention', value: mention })
    else values.push({ type: 'text', value: symbol ? asEmoji(symbol) : whole })
  }
  if (index < value.length) values.push({ type: 'text', value: value.slice(index) })
  return values
}
