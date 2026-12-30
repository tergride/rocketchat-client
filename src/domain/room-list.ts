import type { Room } from './model'
import type { AccountSettings } from './settings'

export const hasUnread = (room: Room) => !!(room.alert || room.unread || room.threadUnread.length)
export const canMarkRead = (room: Room) => !room.encrypted || room.keyState === 'ready'
export const byName = (list: AccountSettings, id: string) => (list.sectionOrder[id] ?? (list.alphabetical ? 'name' : 'recent')) === 'name'

const order = ['unread', 'star', 'livechat', 'teams', 'channels', 'discussions', 'direct', 'recent', 'all'] as const
type Section = typeof order[number]

function section(room: Room, grouping: AccountSettings['roomGrouping']): Section {
  if (grouping === 'all') return 'all'
  if (grouping === 'activity' && hasUnread(room)) return 'unread'
  if (room.favorite) return 'star'
  if (grouping === 'activity') return 'recent'
  if (room.type === 'l') return 'livechat'
  if (room.teamMain) return 'teams'
  if (room.parentId) return 'discussions'
  return room.type === 'd' ? 'direct' : 'channels'
}

export function groupRooms(source: Room[], list: AccountSettings, language: string, query: string, unread: boolean) {
  const match = query.trim().replace(/^[@#]/, '').toLowerCase()
  const grouped = new Map<Section, Room[]>()
  for (const room of source) {
    if (unread && !hasUnread(room)) continue
    if (match && !(room.title + ' ' + room.name).toLowerCase().includes(match)) continue
    const id = section(room, list.roomGrouping)
    const bucket = grouped.get(id) ?? []
    bucket.push(room)
    grouped.set(id, bucket)
  }
  const collator = new Intl.Collator(language, { numeric: true, sensitivity: 'base' })
  return order.flatMap(id => {
    const rooms = grouped.get(id)
    if (!rooms) return []
    const alphabetical = byName(list, id)
    rooms.sort((a, b) => alphabetical ? collator.compare(a.title, b.title) : b.lastTime - a.lastTime)
    return [{ id, rooms }]
  })
}
