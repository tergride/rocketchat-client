export interface ChatPreferences {
  displayAvatars: boolean
  sidebarDisplayAvatar: boolean
  hideUsernames: boolean
  hideRoles: boolean
  showThreadsInMainChannel: boolean
  convertAsciiEmoji: boolean
  useEmojis: boolean
  autoImageLoad: boolean
  saveMobileBandwidth: boolean
  hideFlexTab: boolean
  collapseMediaByDefault: boolean
  enableAutoAway: boolean
  idleTimeLimit: number
  highlights: string[]
  dontAskAgainList: { action: string; label: string }[]
  featuresPreview: { name: string; value: boolean }[]
  desktopNotifications: 'all' | 'mentions' | 'nothing' | 'default'
  pushNotifications: 'all' | 'mentions' | 'nothing' | 'default'
  emailNotificationMode: 'mentions' | 'nothing' | 'default'
  masterVolume: number
  notificationsSoundVolume: number
  desktopNotificationRequireInteraction: boolean
  newMessageNotification: string
  newRoomNotification: string
  muteFocusedConversations: boolean
  mentionsWithSymbol: boolean
  notifyCalendarEvents: boolean
  unreadAlert: boolean
  omnichannelTranscriptEmail: boolean
  omnichannelHideConversationAfterClosing: boolean
}

export const chatDefaults: ChatPreferences = {
  displayAvatars: true, sidebarDisplayAvatar: true, hideUsernames: false, hideRoles: false, showThreadsInMainChannel: false,
  useEmojis: true, convertAsciiEmoji: true, autoImageLoad: true, collapseMediaByDefault: false, saveMobileBandwidth: true, hideFlexTab: false,
  enableAutoAway: true, idleTimeLimit: 300, highlights: [], dontAskAgainList: [], featuresPreview: [], desktopNotifications: 'all', pushNotifications: 'all',
  desktopNotificationRequireInteraction: false,
  emailNotificationMode: 'mentions', masterVolume: 100, notificationsSoundVolume: 100, newMessageNotification: 'chime',
  newRoomNotification: 'door', muteFocusedConversations: true,
  mentionsWithSymbol: false, notifyCalendarEvents: true, unreadAlert: true,
  omnichannelTranscriptEmail: false, omnichannelHideConversationAfterClosing: true,
}

export const preferenceNames = Object.keys(chatDefaults) as (keyof ChatPreferences)[]

export function preferencePatch(original: ChatPreferences, next: ChatPreferences, fields: readonly (keyof ChatPreferences)[]) {
  return Object.fromEntries(fields.filter(key => JSON.stringify(original[key]) !== JSON.stringify(next[key]))
    .map(key => [key, next[key]])) as Partial<ChatPreferences>
}

export function notificationVolume(preferences: ChatPreferences) {
  return preferences.masterVolume * preferences.notificationsSoundVolume / 10000
}

export function confirmHiding(preferences: ChatPreferences) {
  return !preferences.dontAskAgainList?.some(item => item.action === 'hideRoom')
}

export function hideAnswers(preferences: ChatPreferences, ask: boolean, label: string) {
  const others = (preferences.dontAskAgainList ?? []).filter(item => item.action !== 'hideRoom')
  return ask ? others : [...others, { action: 'hideRoom', label }]
}
