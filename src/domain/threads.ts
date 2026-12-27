import type { Message, Page, Room, ThreadCount } from './model'

// A subscription carries root IDs only. Room reads do not mark individual threads as read.
export function syncThreadCounts(room: Room, previous: Room | undefined, checkedAt: number) {
  const prior = new Map(previous?.threadCounts?.map(counter => [counter.id, counter]))
  room.threadsCheckedAt = checkedAt
  room.threadCounts = room.threadUnread.map(id => prior.get(id) ?? {
    id, value: 1, partial: true,
    since: previous && !previous.threadUnread.includes(id)
      ? previous.threadReads?.find(read => read.id === id)?.time ?? previous.threadsCheckedAt : undefined,
  })
}

export function threadCount(room: Room, id: string) {
  return room.threadCounts?.find(entry => entry.id === id)
}

export function countReplies(counter: ThreadCount, user: string, rid: string, page: Page) {
  const incoming = new Set<string>()
  let complete = !page.more
  for (const message of page.messages) {
    if (message.thread !== counter.id || message.rid !== rid) continue
    if (counter.since && message.time <= counter.since) {
      complete = true
      continue
    }
    if (!message.system && message.author.id !== user) incoming.add(message.id)
  }
  // With no earlier subscription snapshot we know only that at least one reply is new.
  if (!counter.since) return { value: 1, partial: !complete || incoming.size !== 1 }
  return { value: Math.max(1, incoming.size), partial: !complete || !incoming.size }
}

export function threadLabel(counter: ThreadCount, root: Message) {
  const value = Math.min(counter.value, 99)
  return String(value) + (counter.value > 99 || counter.partial && root.replies !== 1 ? '+' : '')
}

export function markThreadRead(room: Room, id: string, lastReply?: number) {
  if (lastReply) room.threadReads = [...room.threadReads ?? [], { id, time: lastReply }]
  room.threadUnread = room.threadUnread.filter(item => item !== id)
  room.threadMentions = room.threadMentions?.filter(item => item !== id)
  room.threadCounts = room.threadCounts?.filter(counter => counter.id !== id)
}
