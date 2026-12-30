import { string, type Json } from './json'

export function uploadId(value: unknown) {
  const match = /(?:^|\/)file-upload\/([^/?#]+)/.exec(string(value).split(/[?#]/)[0] ?? '')
  if (!match?.[1]) return ''
  try { return decodeURIComponent(match[1]) } catch { return '' }
}

export function isUpload(item: Json) {
  if (item.message_link || item.type === 'removed-file') return false
  const path = string(item.title_link)
  return Boolean(string(item.fileId) || item.title_link_download || item.image_url || item.video_url || item.audio_url ||
    (path.startsWith('/') && !path.startsWith('//') && uploadId(path)))
}
