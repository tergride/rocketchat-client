import type { AdminPage } from './console'

export interface Role {
  id: string
  name: string
  description: string
  protected: boolean
  room: boolean
  mandatory2fa: boolean
}

export type RoleMember = { id: string; name: string; username: string }

export interface RoleApi {
  list(): Promise<Role[]>
  members(role: Role, room: string, offset: number): Promise<AdminPage<RoleMember>>
  membership(role: Role, room: string, username: string, add: boolean): Promise<void>
  permission(role: Role, id: string, grant: boolean): Promise<void>
  delete(role: Role): Promise<void>
}

const hiddenPermissions = new Set([
  'access-marketplace', 'manage-apps', 'access-federation', 'view-federation-data',
  'call-management', 'view-device-management', 'view-engagement-dashboard', 'request-pdf-transcript',
  'can-audit', 'can-audit-log', 'manage-license', 'manage-licenses',
  'view-canned-responses', 'manage-livechat-canned-responses', 'manage-livechat-units', 'manage-livechat-monitors',
  'manage-livechat-priorities', 'manage-livechat-sla', 'manage-livechat-tags', 'manage-livechat-contact-identification',
  'block-livechat-contact', 'unblock-livechat-contact', 'on-hold-livechat-room', 'on-hold-others-livechat-room',
  'save-canned-responses', 'save-all-canned-responses', 'save-department-canned-responses',
])

const hiddenSettings = new Set([
  'Accounts_Default_User_Preferences_desktopNotificationVoiceCalls', 'Accounts_Default_User_Preferences_voipRingerVolume',
  'Accounts_Default_User_Preferences_enableMobileRinging', 'Canned_Responses_Enable',
  'Livechat_Block_Unknown_Contacts', 'Livechat_Block_Unverified_Contacts', 'Livechat_Require_Contact_Verification',
  'Livechat_allow_manual_on_hold', 'Livechat_allow_manual_on_hold_upon_agent_engagement_only', 'Omnichannel_sorting_mechanism',
  'Accounts_Default_User_Preferences_omnichannelTranscriptPDF', 'Cloud_Workspace_AirGapped_Restrictions_Remaining_Days',
  'Omnichannel_call_provider',
])

export function availableSetting(id: string) {
  return !hiddenSettings.has(id) && !/^(?:ABAC|AI_Center|Apps_Framework|Device_Management|Enterprise|Federation|LDAP|Message_Read_Receipt|OTR|Outlook_Calendar|SAML|VideoConf|Video_Conference|WebRTC|XMPP|VoIP)(?:$|_)/.test(id)
}

export function visiblePermission(id: string) {
  if (id.startsWith('change-setting-')) return availableSetting(id.slice('change-setting-'.length))
  return !hiddenPermissions.has(id) && !/^(?:abac-|manage-abac-|view-abac-|videoconf-|voip-)|voice-calls$/.test(id)
}
