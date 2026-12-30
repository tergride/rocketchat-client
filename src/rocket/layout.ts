import type { CardAction, CardGrid, MessageCard } from '../domain/cards'
import { externalLink } from '../domain/urls'
import { richLabel } from './rich-blocks'
import { array, object, string, type Json } from './json'

export const blockText = (value: unknown) => (string(value) || string(object(value).text)).slice(0, 4096)
export const blockLabel = (value: unknown) => (blockText(value) || blockText(object(value).text)).slice(0, 240)
const description = (value: unknown) => Array.isArray(value) ? value.slice(0, 20).map(blockText).join(' ').slice(0, 4096) : blockText(value)

// The closest layout or container provides the block ID when its child omits it.
export function layoutBlocks(input: unknown, owner: string, limit = 100) {
  const rows: Json[] = []
  let incomplete = false
  let count = 0
  function visit(values: unknown[], parent = '', app = owner, depth = 0) {
    for (const raw of values) {
      if (++count > limit || depth > 7) { incomplete = true; break }
      const node = object(raw)
      const kind = node.type
      const appId = string(node.appId) || app
      if (app && appId !== app) { incomplete = true; continue }
      const children = (data: unknown, id = parent) => visit(array(data), id, appId, depth + 1)
      if (kind === 'conditional') {
        const when = object(node.when)
        if (node.when === undefined || node.when && typeof node.when === 'object' &&
            !Array.isArray(node.when) && (when.engine === undefined || array(when.engine).includes('rocket.chat'))) children(node.render)
        continue
      }
      const id = string(node.blockId) || string(node.block_id) || parent
      const row = { ...node, blockId: id, appId }
      if (kind === 'layout') {
        if (node.is_label_visible === true) rows.push({ type: 'header', text: node.label })
        const items = array(node.rows).slice(0, limit + 1).flatMap(value =>
          array(object(value).items).slice(0, limit + 1).map(item => object(item).block))
        children(items.length ? items : node.fallback, id)
      } else if (kind === 'container') {
        rows.push({ ...row, title: node.title || richLabel(node.rich_text_title) })
        children(node.child_blocks, id)
      } else if (kind === 'carousel') children(node.elements, id)
      else if (kind === 'plan') {
        rows.push(row)
        children(array(node.tasks).slice(0, limit + 1).map(task => ({ ...object(task), type: 'task_card' })), id)
      } else if (kind === 'info_card') {
        children(array(node.rows).slice(0, limit + 1).map(part => ({
          type: 'context', elements: [...array(object(part).elements).slice(0, 16), object(part).action],
        })), id)
      } else rows.push(row)
    }
  }
  visit(array(input))
  return { rows, incomplete }
}

export function presentation(item: Json, inline: string[]): Partial<MessageCard> {
  const plan = item.type === 'task_card'
  const variant = item.level || item.variant
  const tone = variant === 'danger' || variant === 'error' ? 'error' : variant === 'warning' ? 'warning' : undefined
  const status = plan && (item.status === 'in_progress' || item.status === 'pending' || item.status === 'complete' || item.status === 'error')
    ? item.status : undefined
  const title = item.type === 'header' ? blockLabel(item.text) :
    plan && item.hide_title === true ? '' : description(item.title).slice(0, 240)
  const video = item.type === 'video'
  const link = [item.externalUrl, item.oembedUrl, item.imageUrl, item.title_url, item.video_url, object(item.accessory).imageUrl,
    object(item.hero_image).image_url, object(item.preview).url, object(item.thumb).url]
    .map(value => externalLink(string(value))).find(Boolean)
  const text = item.type === 'header' ? '' : richLabel(item) || blockText(item.text) || inline.join(' · ') ||
    blockText(item.altText) || blockText(item.alt_text)
  const body = [text, blockText(item.body), description(item.description), richLabel(item.details), richLabel(item.output)]
    .filter(Boolean).join('\n').slice(0, 32768)
  const caption = [blockLabel(item.subtitle), blockLabel(item.subtext), video && blockLabel(item.provider_name),
    video && blockLabel(item.author_name)].filter(Boolean).join(' · ')
  return { title, body, caption, status, tone, url: link }
}

export function blockTable(item: Json, action: (source: Json) => CardAction | undefined): CardGrid | undefined {
  if (item.type !== 'table' && item.type !== 'data_table') return
  const rows = array(item.rows)
  let truncated = rows.length > 200
  let left = 1200
  const data = rows.slice(0, 200).map(raw => {
    const row = array(raw)
    if (row.length > 20 || row.length > left) truncated = true
    const cells = row.slice(0, Math.min(20, left))
    left -= cells.length
    return cells.map(object).map(cell => {
      const field = cell.type === 'action_cell' ? object(cell.fallback) : cell
      const text = (richLabel(field) || blockText(field.text) ||
        (typeof field.value === 'number' && Number.isFinite(field.value) ? String(field.value) : '')).slice(0, 1024)
      return { text, action: cell.type === 'action_cell' ? action(object(cell.element)) : undefined }
    })
  }).filter(cells => cells.length)
  const header = item.row_header_column_index
  if (!data.length) return
  return { rows: data, truncated, caption: blockLabel(item.caption),
    header: typeof header === 'number' && Number.isInteger(header) ? header : undefined }
}

export function blockSeries(item: Json) {
  if (item.type !== 'data_visualization') return
  const chart = object(item.chart)
  const series = chart.type === 'pie' ? [{ data: chart.segments }] : array(chart.series)
  const values = series.slice(0, 8).map(object).flatMap(group => {
    const name = blockLabel(group.name)
    const points = array(group.data).slice(0, 100).map(object).flatMap(point => {
      const label = blockLabel(point.label)
      if (!label || typeof point.value !== 'number' || !Number.isFinite(point.value)) return []
      return [{ label, value: point.value }]
    })
    return points.length ? [{ name, points }] : []
  })
  const truncated = series.length > 8 || series.slice(0, 8).some(group => array(object(group).data).length > 100)
  return values.length ? { series: values, truncated } : undefined
}
