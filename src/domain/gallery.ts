import type { Attachment, Message } from './model'

// A reply to a file list request can arrive after a deletion over the live stream.
export function collectRemovedFiles(removedFiles: Set<string>, messages: Message[], previous?: Message[]) {
  const remaining = new Set<string>()
  for (const message of messages) {
    if (message.removedFiles === 'all') continue
    remaining.add(message.id)
    for (const id of message.removedFiles ?? []) removedFiles.add(id)
  }
  for (const message of previous ?? []) {
    if (!message.attachments.length || remaining.has(message.id)) continue
    for (const file of message.attachments) if (file.id) removedFiles.add(file.id)
  }
}

export function olderImages(initial: Attachment, messages: Message[], panel: Attachment[] = []) {
  if (!initial.id) return []
  const visible = messages.flatMap(message => message.attachments)
  const before = visible.findIndex(file => file.id === initial.id)
  const start = panel.findIndex(file => file.id === initial.id)
  return [
    ...panel.slice(start < 0 ? panel.length : start + 1),
    ...visible.slice(0, Math.max(before, 0)).reverse(),
  ].filter(file => file.kind === 'image' && file.id)
}

export function galleryImages(files: Attachment[], removed: Set<string>) {
  const keys = new Set<string>()
  return files.filter(file => {
    if (file.kind !== 'image' || !file.id || keys.has(file.id) || removed.has(file.id)) return false
    keys.add(file.id)
    return true
  })
}
