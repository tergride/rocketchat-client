import { imageExtension, imageName, type WorkspaceImage } from '../../domain/admin/assets'
import { workspaceImage } from '../../domain/urls'
import { array, object, string, time, type Json } from '../json'

function localImage(value: unknown, name?: string) {
  const path = string(value).replace(/^\//, '')
  if (name && !path.startsWith('assets/' + name + '.')) return
  const [base] = path.split('?')
  if (base && workspaceImage.test('/' + base) && /^[^?]+(?:\?[a-zA-Z0-9_-]+)?$/.test(path)) return '/' + path
}

export function decodeImage(row: Json): WorkspaceImage | undefined {
  const name = string(row.asset)
  if (!imageName(name) || row._id !== 'Assets_' + name || row.group !== 'Assets' && !(name === 'livechat_widget_logo' && row.group === 'Omnichannel')) return
  const rules = object(row.fileConstraints)
  const extensions = array(rules.extensions).map(item => string(item)).filter(imageExtension)
  const { width, height } = rules
  if (!extensions.length || width !== undefined && (typeof width !== 'number' || !Number.isSafeInteger(width) || width < 1) ||
    height !== undefined && (typeof height !== 'number' || !Number.isSafeInteger(height) || height < 1)) return
  const value = object(row.value)
  const url = localImage(value.url, name)
  if (value.url && !url) return
  return { name, extensions, width, height, url, original: localImage(value.defaultUrl), updated: time(row._updatedAt) }
}
