import { t } from '../i18n'
import { isTauri } from '@tauri-apps/api/core'
import { ClientError } from '../domain/errors'
import { externalLink } from '../domain/urls'

export async function openExternal(href: string) {
  const safe = externalLink(href)
  if (!safe) throw new ClientError('denied')
  if (isTauri()) await (await import('@tauri-apps/plugin-opener')).openUrl(safe)
  else window.open(safe, '_blank', 'noopener,noreferrer')
}

export function fileName(name: string) {
  return name.replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_').replace(/^\.+/, '').trim() || t('common.attachment')
}

export async function saveFile(data: Blob, name: string) {
  const filename = fileName(name)
  if (isTauri()) {
    const { save } = await import('@tauri-apps/plugin-dialog')
    const { writeFile } = await import('@tauri-apps/plugin-fs')
    const target = await save({ defaultPath: filename })
    if (!target) return false
    await writeFile(target, data.stream())
  } else {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(data)
    link.download = filename
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 5000)
  }
  return true
}
