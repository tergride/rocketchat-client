import type { Message, MessageQuote, Room } from './model'
import { externalLink, roomLink, serverUrl } from './urls'

export function quotedMessage(message: Message, server: string, rooms: Room[]) {
  const quotes: (MessageQuote & { id: string; rid?: string; local: boolean })[] = []
  const attachments = new Map(message.quotes?.map(quote => [externalLink(quote.href), quote]))
  const add = (input: string) => {
    const href = externalLink(input)
    if (!href || quotes.length >= 10) return false
    const saved = attachments.get(href)
    try {
      const target = roomLink(server, href)
      const link = new URL(href)
      // A server can change its public address. Never follow the old host or match another local room by name.
      const path = !target && link.pathname.match(/\/(?:channel|group|direct|live)\/[^/]+\/?$/)?.[0]
      const route = target ?? (path ? roomLink(server, serverUrl(server) + path + link.search) : undefined)
      const room = route && rooms.find(room => (target || room.id === message.rid) && room.type === route.type &&
        (room.id === route.name || room.name === route.name || room.peer === route.name))
      const id = (target || room) && route?.id || (saved && link.searchParams.get('msg'))
      if (!id || id === message.id || id.length > 256 || /[\s/\\]/.test(id)) return false
      if (quotes.some(quote => quote.href === href)) return true
      quotes.push({ href, id, rid: target && room?.id, local: room?.id === message.rid,
        author: saved?.author ?? '', time: saved?.time ?? 0, text: saved?.text ?? '', translations: saved?.translations })
      return true
    } catch { return false }
  }
  let text = message.text
  for (let i = 0; i < 10; i++) {
    const marker = /^\[ *\]\((https?:\/\/[^\s)]+)\)[ \t]*\r?\n?/i.exec(text)
    if (!marker || !add(marker[1]!)) break
    text = text.slice(marker[0].length)
  }
  for (const link of attachments.keys()) {
    if (text.includes(link) && add(link) && text.trim() === link) text = ''
  }
  return { quotes, text }
}
