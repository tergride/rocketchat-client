import { language, t } from '@/i18n'
import { durationUnit, timeFactors, type Setting } from '@/domain/admin/settings'

export function durationLabel(value: number) {
  const unit = durationUnit(value)
  return new Intl.NumberFormat(language.value, { style: 'unit', unit: unit.slice(0, -1), unitDisplay: 'long' })
    .format(value / timeFactors[unit])
}

const alerts = [
  'E2EE_alert',
  'Experimental_Feature_Alert',
  'FileUpload_Enable_json_web_token_for_files_Alert',
  'FileUpload_MediaTypeBlackList_Alert',
  'Force_visitor_to_accept_data_processing_consent_enabled_alert',
  'IRC_Enabled_Alert',
  'Language_setting_warning',
  'MCP_Alpha_Alert',
  'MCP_Extended_API_Alert',
  'Message_Read_Receipt_Archive_Enabled_Alert',
  'OAuth_button_colors_alert',
  'Omnichannel_allow_force_close_conversations_alert',
  'Omnichannel_enable_department_removal_alert',
  'Prometheus_Garbage_Collector_Alert',
  'Push_Setting_Requires_Restart_Alert',
  'This_is_a_deprecated_feature_alert',
] as const

export function settingAlert(item: Setting) {
  if (item.id === 'RetentionPolicy_Enabled') return t('admin.retentionRisk')
  if (item.alert === 'Force_Encryption_For_Private_Rooms_Alert') return ''
  const known = alerts.find(id => id === item.alert)
  return known ? t(`admin.${known}`) : item.alert
}
