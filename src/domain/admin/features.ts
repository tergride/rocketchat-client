export const featureSetting = 'Accounts_Default_User_Preferences_featuresPreview'
export const previewFlags = ['secondarySidebar', 'roomToolboxLayout', 'realtimeMessageComposer', 'sidebarRail'] as const

export function featureDefaults(raw: unknown) {
  try {
    const data: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (!Array.isArray(data)) return
    const values = new Map<string, boolean>()
    for (const row of data) {
      if (!row || typeof row !== 'object' || typeof row.name !== 'string' || typeof row.value !== 'boolean') return
      values.set(row.name, row.value)
    }
    return values
  } catch { return }
}

export function changeFeature(raw: string, key: typeof previewFlags[number], next: boolean) {
  const values = featureDefaults(raw)
  if (!values) return raw
  values.set(key, next)
  return JSON.stringify([...values].map(([name, value]) => ({ name, value })))
}
