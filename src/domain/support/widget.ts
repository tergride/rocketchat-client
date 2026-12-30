import type { Setting, SettingsApi } from '../admin/settings'

export const appearanceKeys = [
  'Livechat_title',
  'Livechat_title_color',
  'Livechat_enable_message_character_limit',
  'Livechat_message_character_limit',
  'Livechat_show_agent_info',
  'Livechat_show_agent_email',
  'Livechat_display_offline_form',
  'Livechat_offline_form_unavailable',
  'Livechat_offline_message',
  'Livechat_offline_success_message',
  'Livechat_offline_title',
  'Livechat_offline_title_color',
  'Livechat_offline_email',
  'Livechat_conversation_finished_message',
  'Livechat_registration_form',
  'Livechat_name_field_registration_form',
  'Livechat_email_field_registration_form',
  'Livechat_registration_form_message',
  'Livechat_conversation_finished_text',
  'Livechat_hide_watermark',
  'Livechat_background',
  'Livechat_widget_position',
  'Livechat_hide_system_messages',
  'Omnichannel_allow_visitors_to_close_conversation',
  'Livechat_hide_expand_chat',
] as const
export type WidgetSetting = Setting & { id: (typeof appearanceKeys)[number] }

export const eventNames = ['Start', 'Close', 'ChatTaken', 'ChatQueued', 'Forward', 'OfflineMsg', 'VisitorMessage', 'AgentMessage'] as const
export type EventName = (typeof eventNames)[number]
export type Events = Partial<Record<EventName, boolean>>
export type Delivery = {
  revision: string
  configured: boolean
  origin: string
  secret: boolean
  timeout: number
  events: Events
}
export type Changes = { url?: string; token?: string; timeout: number; events: Events }

export interface WidgetApi extends Pick<SettingsApi, 'save'> {
  appearance(): Promise<WidgetSetting[]>
  delivery(): Promise<Delivery>
  change(initial: Delivery, next: Changes): Promise<void>
  test(initial: Delivery): Promise<void>
}

export function endpointOrigin(address: string) {
  try {
    const url = new URL(address)
    if (url.protocol !== 'https:' && url.protocol !== 'http:' || url.username || url.password || url.hash) return ''
    return url.origin
  } catch { return '' }
}

export function widgetCode(server: string) {
  const url = new URL(server)
  if (!endpointOrigin(server) || url.search) return ''
  const base = (url.href.replace(/\/$/, '') + '/livechat').replaceAll('<', '%3C').replaceAll('>', '%3E')
  return `<script>
(() => {
  const chat = callback => chat._.push(callback)
  chat._ = []
  chat.url = ${JSON.stringify(base)}
  window.RocketChat = chat
  const script = document.createElement('script')
  script.async = true
  script.src = chat.url + '/rocketchat-livechat.min.js'
  document.head.appendChild(script)
})()
</script>`
}
