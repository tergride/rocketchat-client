import { blockLabel as label, blockSeries, blockTable, blockText as text, layoutBlocks, presentation } from './layout'
import type { CardAction, MessageCard, Recipient } from '../domain/cards'
import { externalLink } from '../domain/urls'
import { isUpload, uploadId } from './uploads'
import { array, object, string, translations, type Json } from './json'

export const appId = (id: string) => /^[A-Za-z0-9_-]{1,128}$/.test(id)
const url = (value: unknown) => externalLink(string(value))
const fields = (data: unknown) => array(data).slice(0, 20).flatMap(entry => {
  const title = label(object(entry).title)
  const value = text(object(entry).value) || text(entry)
  return value ? [{ title, value, short: object(entry).short === true || !title }] : []
})

function recipients(value: string) {
  let raw: unknown
  try { raw = JSON.parse(value) } catch { return }
  if (!Array.isArray(raw) || !raw.length || raw.length > 100) return
  const result: Recipient[] = []
  for (const item of raw) {
    const id = string(object(item)._id)
    const username = string(object(item).username)
    if (!id || id.length > 256 || !username || username.length > 256 ||
        ['all', 'here'].includes(id) || result.some(row => row.id === id)) return
    result.push({ id, username })
  }
  return result
}

function decodeAction(block: Json, item: Json): CardAction[] {
  if (block.appId && item.appId && block.appId !== item.appId) return []
  const app = string(item.appId) || string(block.appId)
  const id = string(item.actionId) || string(item.action_id)
  const blockId = string(item.blockId) || string(item.block_id) || string(block.blockId) || string(block.block_id)
  if (app === 'media-call-core') {
    if (item.disabled === true || item.type !== 'icon_button' || id !== 'open-history' ||
      !blockId || blockId.length > 256 || /[\s/?#\\]/.test(blockId) || item.url) return []
    return [{ app, id, label: '', block: blockId, primary: false, danger: false }]
  }
  if (item.disabled === true || !['button', 'icon_button'].includes(string(item.type))) return []
  const title = label(item.text) || label(item.label) || label(item.accessibility_label) || id
  if (!title) return []
  const action = { app, id, label: title, block: blockId, primary: item.style === 'primary', danger: item.style === 'danger' }
  const link = url(item.url)
  if (link && app !== 'mention-core') return [{ ...action, url: link }]
  if (app !== 'mention-core' || item.url || !blockId || blockId.length > 256 ||
      !['add-users', 'share-message', 'dismiss'].includes(id)) return []
  const value = string(item.value)
  const users = value.length <= 32768 && recipients(value)
  return users ? [{ ...action, recipients: users }] : []
}

function blocks(data: unknown, fallbackApp = ''): MessageCard[] {
  return array(data).slice(0, 100).flatMap((raw): MessageCard[] => {
    const item = object(raw)
    if (fallbackApp && item.appId && item.appId !== fallbackApp) return []
    if (item.type === 'divider') return [{ kind: 'divider' }]
    if (item.type === 'video_conf' && item.appId === 'videoconf-core') {
      const id = string(item.callId)
      if (!id || id.length > 256 || /[\s/?#\\]/.test(id) || id === '.' || id === '..') return []
      return [{ kind: 'conference', title: label(item.title) || undefined }]
    }
    if (item.type === 'input') return []
    const app = { ...item, appId: string(item.appId) || fallbackApp }
    const items = [...array(item.elements).slice(0, 16), ...array(item.actions).slice(0, 16), item.accessory].map(object)
    const actions = items.flatMap(element => decodeAction(app, element))
    const inline = items.filter(element => element.type === 'plain_text' || element.type === 'mrkdwn').map(text)
    const parts = fields(item.fields)
    const content = presentation(item, inline)
    const grid = blockTable(item, element => decodeAction(app, element)[0])
    const chart = blockSeries(item)
    if (!actions.length && !parts.length && !content.title && !content.body && !content.url && !content.caption && !grid && !chart) return []
    return [{ kind: 'block', ...content, grid, ...chart, actions, fields: parts }]
  })
}

export function messageCards(data: Json) {
  const layout = layoutBlocks(data.blocks, string(data.appId))
  const result: MessageCard[] = blocks(layout.rows, string(data.appId))
  if (layout.incomplete && result.length) result[result.length - 1]!.truncated = true
  for (const item of array(data.attachments).slice(0, 12).map(object)) {
    if (item.message_link || item.type === 'removed-file') continue
    const media = isUpload(item)
    const title = media ? '' : label(item.title)
    const body = text(item.text) || (!media ? text(item.description) : '')
    const caption = [label(item.author_name), label(item.pretext)].filter(Boolean).join(' · ')
    const link = media && (item.fileId || uploadId(item.title_link)) ? '' : url(item.title_link) || url(item.image_url) || url(item.author_link)
    const parts = fields(item.fields)
    if (title || body || caption || link || parts.length) result.push({
      kind: 'attachment', title, body, caption, url: link || undefined, fields: parts,
      translations: body && !media ? translations(item.translations) : undefined,
    })
  }
  const previews = new Set<string>()
  for (const item of array(data.urls).slice(0, 8).map(object)) {
    const meta = object(item.meta)
    const href = url(item.url)
    if (!href || item.ignoreParse || previews.has(href)) continue
    const title = label(meta.ogTitle || meta.twitterTitle || meta.title || meta.pageTitle || meta.oembedTitle)
    const body = text(meta.ogDescription || meta.twitterDescription || meta.description)
    const caption = label(meta.ogSiteName || meta.oembedProviderName || meta.oembedAuthorName)
    if (!title && !body && !caption) continue
    previews.add(href)
    result.push({ kind: 'preview', title, body, caption, url: href })
  }
  return result.length ? result : undefined
}
