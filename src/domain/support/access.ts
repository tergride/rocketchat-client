const sections = {
  contacts: ['view-livechat-contact'],
  workload: ['view-livechat-queue'],
  dashboard: ['view-livechat-manager'],
  staff: ['manage-livechat-agents', 'view-livechat-manager'],
  departments: ['view-livechat-departments', 'manage-livechat-departments'],
  hours: ['view-livechat-business-hours'],
  triggers: ['view-livechat-manager'],
  fields: ['view-livechat-customfields'],
  appearance: ['view-livechat-appearance'],
  installation: ['view-livechat-installation'],
  webhooks: ['view-livechat-webhooks'],
  preferences: ['view-l-room'],
}

export type SupportSection = keyof typeof sections
const keys = Object.keys(sections) as SupportSection[]

export function supportSections(allowed: (permission: string) => boolean) {
  return keys.filter(key => sections[key].some(allowed) &&
    (key !== 'workload' || allowed('view-l-room')) &&
    (key !== 'appearance' && key !== 'webhooks' || allowed('view-livechat-manager')))
}
