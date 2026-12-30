import type { Server } from './model'

// Only names in the message body may leave the E2EE envelope. Never evaluate a server's regex.
const excluded = /```[\s\S]*?(?:```|$)|`[^`\n]*(?:`|$)|\[[^\[\]\n]*\]\([^)\n]+\)|https?:\/\/\S+/gu
const target = /(?:^|[\s>])([@#][\p{Letter}\p{Number}_-][\p{Letter}\p{Number}_.-]*(?:@[\p{Letter}\p{Number}_.-]+)?(?::[a-zA-Z0-9_.-]+)?)/gu

export function sharedMentions(text: string, policy: Server['encryption']) {
  if (policy?.enabled && policy.mentions === true) return collectMentions(text)
}

export function collectMentions(text: string) {
  if (!/[@#]/.test(text)) return
  const users = new Set<string>()
  const channels = new Set<string>()
  for (const match of text.replace(excluded, ' ').matchAll(target)) {
    const name = match[1]!.replace(/\.+$/, '')
    if (name.length > 255) continue
    if (name.startsWith('@')) users.add(name)
    else channels.add(name.split(':')[0]!)
  }
  if (users.size || channels.size) return { users: [...users], channels: [...channels] }
}
