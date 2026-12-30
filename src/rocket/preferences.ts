import { object } from './json'
import { featureDefaults } from '../domain/admin/features'
import { chatDefaults, preferenceNames, type ChatPreferences } from '../domain/chat-preferences'

export const preferenceSettings = preferenceNames.map(key => 'Accounts_Default_User_Preferences_' + key)

export function decodePreferences(values: Record<string, unknown>, defaults: ChatPreferences = chatDefaults): ChatPreferences {
  const result = { ...chatDefaults, ...defaults }
  for (const key of preferenceNames) {
    const value = values[key]
    if (key === 'dontAskAgainList') {
      if (Array.isArray(value)) result.dontAskAgainList = value.map(object).flatMap(({ action, label }) =>
        typeof action === 'string' && action && typeof label === 'string' ? [{ action, label }] : [])
    } else if (key === 'featuresPreview') {
      const flags = featureDefaults(value)
      if (flags) result.featuresPreview = [...flags].map(([name, value]) => ({ name, value }))
    } else if (key === 'highlights') {
      if (Array.isArray(value)) result.highlights = [...new Set(value.filter((s): s is string => typeof s === 'string' && !!s.trim() && s.length <= 256))].slice(0, 100)
    } else if (key === 'desktopNotifications' || key === 'pushNotifications') {
      if (value === 'all' || value === 'mentions' || value === 'nothing' || value === 'default') result[key] = value
    } else if (key === 'emailNotificationMode') {
      if (value === 'mentions' || value === 'nothing' || value === 'default') result[key] = value
    } else if (key === 'masterVolume' || key === 'notificationsSoundVolume') {
      if (typeof value === 'number' && value >= 0 && value <= 100) result[key] = Math.round(value)
    } else if (key === 'idleTimeLimit') {
      if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 60 && value <= 86400) result[key] = value
    } else if (key === 'newMessageNotification' || key === 'newRoomNotification') {
      if (typeof value === 'string' && value.length < 128 && value) result[key] = value
    } else if (typeof value === 'boolean') result[key] = value
  }
  return result
}
