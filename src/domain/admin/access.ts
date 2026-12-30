import { settingsPermissions } from './settings'

const permissions = {
  overview: ['view-statistics'],
  setup: ['edit-privileged-setting'],
  users: ['view-user-administration'],
  roles: ['access-permissions', 'access-setting-permissions'],
  invites: ['create-invite-links', 'bulk-register-user'],
  rooms: ['view-room-administration'],
  moderation: ['view-moderation-console'],
  statuses: ['manage-user-status'],
  presence: ['edit-other-user-info', 'view-full-other-user-info'],
  emoji: ['manage-emoji'],
  sounds: ['manage-sounds'],
  inboxes: ['manage-email-inbox'],
  mailer: ['access-mailer'],
  hooks: ['manage-incoming-integrations', 'manage-own-incoming-integrations', 'manage-outgoing-integrations', 'manage-own-outgoing-integrations'],
  oauth: ['manage-oauth-apps'],
  imports: ['run-import', 'view-import-operations'],
  settings: [...settingsPermissions, 'add-oauth-service'],
  analytics: ['view-statistics'],
} as const

export type AdminSection = keyof typeof permissions

export function sections(allowed: (permission: string) => boolean, visibility = false) {
  return (Object.keys(permissions) as AdminSection[]).filter(section => {
    if (section === 'presence') return visibility && permissions.presence.every(allowed)
    return permissions[section].some(allowed)
  })
}
