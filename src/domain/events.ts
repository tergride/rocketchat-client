const events = {
  'uj': 'events.joined',
  'ul': 'events.left',
  'ru': 'events.removed',
  'au': 'events.added',
  'r': 'events.renamed',
  'rm': 'events.deleted',
  'room_changed_topic': 'events.topic',
  'room_changed_announcement': 'events.announcement',
  'room_changed_description': 'events.description',
  'room_e2e_enabled': 'events.encrypted',
  'room_e2e_disabled': 'events.decrypted',
  'room-archived': 'events.archived',
  'room-unarchived': 'events.restored',
  'ujt': 'events.teamJoined',
  'ult': 'events.teamLeft',
  'removed-user-from-team': 'events.teamRemoved',
  'added-user-to-team': 'events.teamAdded',
  'ui': 'events.invited',
  'uir': 'events.rejected',
  'ut': 'events.conversation',
  'wm': 'events.welcome',
  'mute_unmute': 'events.muteChanged',
  'user-muted': 'events.mute',
  'user-unmuted': 'events.unmute',
  'user-banned': 'events.banned',
  'user-unbanned': 'events.unbanned',
  'subscription-role-added': 'events.roleAdded',
  'subscription-role-removed': 'events.roleRemoved',
  'room_changed_privacy': 'events.privacy',
  'room_changed_avatar': 'events.avatar',
  'room-removed-read-only': 'events.writable',
  'room-set-read-only': 'events.restricted',
  'room-disallowed-reacting': 'events.reactionsOff',
  'room-allowed-reacting': 'events.reactionsOn',
  'user-added-room-to-team': 'events.addedRoom',
  'user-converted-to-channel': 'events.toChannel',
  'user-converted-to-team': 'events.toTeam',
  'user-deleted-room-from-team': 'events.deletedRoom',
  'user-removed-room-from-team': 'events.removedRoom',
} as const

export const configurableEvents = Object.entries(events).filter(([id]) => id !== 'user-muted' && id !== 'user-unmuted')

const aliases: Record<string, string> = {
  'room-changed-topic': 'room_changed_topic', 'room-changed-description': 'room_changed_description',
  'room-changed-announcement': 'room_changed_announcement', message_removed: 'rm',
}

function canonical(type: string) { return Object.hasOwn(aliases, type) ? aliases[type]! : type }

const supportEvents = {
  'livechat-started': 'events.supportStarted',
  'livechat-close': 'events.supportClosed',
  livechat_video_call: 'events.supportCall',
  livechat_navigation_history: 'events.supportPage',
  livechat_transfer_history: 'events.supportTransfer',
  livechat_transfer_history_fallback: 'events.supportFallback',
  livechat_transcript_history: 'events.supportTranscript',
  omnichannel_priority_change_history: 'events.supportPriority',
  omnichannel_sla_change_history: 'events.supportService',
  omnichannel_placed_chat_on_hold: 'events.supportHold',
  omnichannel_on_hold_chat_resumed: 'events.supportResume',
} as const

export function eventKey(type: string, command?: string) {
  if (type === 'command' && command === 'connected') return 'events.connected'
  if (Object.hasOwn(supportEvents, type)) return supportEvents[type as keyof typeof supportEvents]
  if (type === 'message_pinned') return 'events.pinned'
  if (type === 'discussion-created') return 'events.discussion'
  const id = canonical(type)
  return Object.hasOwn(events, id) ? events[id as keyof typeof events] : undefined
}

export function hiddenEvent(type: string | undefined, server?: string[], room?: string[]) {
  if (!type) return false
  const key = type === 'user-muted' || type === 'user-unmuted' ? 'mute_unmute' : canonical(type)
  return !!(server?.includes(type) || server?.includes(key) || room?.includes(type) || room?.includes(key))
}
