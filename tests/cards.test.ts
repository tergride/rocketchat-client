import { expect, test, vi } from 'vitest'
import { messageCards } from '../src/rocket/cards'
import { attachments } from '../src/rocket/decode'
import { CardActions } from '../src/rocket/interactions'

const button = { appId: 'app-one', actionId: 'open', type: 'button', text: { text: 'Open' } }
const block = { type: 'actions', blockId: 'select', elements: [button] }

test('previews respect removal, opt-outs, copies, media uploads and external link restrictions', () => {
  const preview = { url: 'https://example.org/doc', meta: { oembedTitle: 'Overview', html: '<iframe>' } }
  const data = messageCards({
    attachments: [
      { message_link: 'quote', text: 'quote' }, { type: 'removed-file', title: 'deleted' },
      { fileId: 'file', title: 'file', title_link_download: true, title_link: preview.url },
      { title: 'Build', fields: [{ title: 'Job', value: 'Done' }] },
    ],
    urls: [preview, preview, { ...preview, url: 'https://user@example.org' },
      { ...preview, url: 'https://example.org/disabled', ignoreParse: true }, { ...preview, url: 'javascript:run()' }],
  })
  expect(data).toMatchObject([
    { kind: 'attachment', title: 'Build', fields: [{ title: 'Job', value: 'Done' }] },
    { kind: 'preview', title: 'Overview', url: preview.url },
  ])
  expect(JSON.stringify(data)).not.toContain('iframe')
})

test('uploads without a download flag keep their metadata and never add a second card', () => {
  const title = 'events.log'
  const first = { fileId: 'item', title, title_link: '/file-upload/item/events.log', description: 'First' }
  const second = { title, title_link: '/file-upload/other/events.log', description: 'Second' }
  const data = {
    files: ['other', 'item'].map(_id => ({ _id, name: title, type: 'text/plain' })),
    attachments: [first, second, { ...first, fileId: 'quote', message_link: 'quote' },
      { type: 'removed-file', fileId: 'removed', title },
      { title: 'Release notes', title_link: 'https://example.org/file-upload/other/doc' }],
  }
  expect(attachments(data)).toMatchObject([
    { id: 'item', description: 'First', type: 'text/plain' }, { id: 'other', description: 'Second', type: 'text/plain' },
  ])
  expect(messageCards(data)).toMatchObject([{ title: 'Release notes', url: 'https://example.org/file-upload/other/doc' }])
})

test('drops unknown actions, malformed recipients', () => {
  const mention = { ...button, appId: 'mention-core', actionId: 'add-users' }
  const elements = [{ ...button, appId: 'invalid/value' }, { ...button, actionId: '' }, { ...button, disabled: true },
    { ...mention, value: 'broken' }, { ...mention, value: JSON.stringify([{ _id: 'all', username: 'all' }]) }]
  expect(messageCards({ blocks: [{ ...block, elements }] })).toBeUndefined()
})

test('keeps safe links and historic calls but does not execute arbitrary app actions', async () => {
  const cards = messageCards({ blocks: [{ ...block, elements: [button, { ...button, url: 'https://example.org/' }] },
    { type: 'video_conf', appId: 'videoconf-core', callId: 'archived' }] })
  expect(cards?.[0]?.actions).toHaveLength(1)
  expect(cards?.[1]).toMatchObject({ kind: 'conference' })
  const mention = vi.fn()
  const api = new CardActions({ mention })
  await expect(api.act({ id: 'm', rid: 'r', private: true }, cards![0]!.actions![0]!, [])).rejects.toMatchObject({ reason: 'invalid' })
  expect(mention).not.toHaveBeenCalled()
})

test('keeps nested table content without sending app actions', () => {
  const input = {
    type: 'input', label: 'Count', element: { type: 'number_input', actionId: 'n', initial_value: '0' },
  }
  const blocks = [
    { type: 'conditional', when: { engine: ['livechat'] }, render: [input] },
    { type: 'container', blockId: 'root', child_blocks: [
      { type: 'conditional', when: { engine: ['rocket.chat'] }, render: [
        { type: 'layout', blockId: 'grid', rows: [{ items: [{ block: input }] }] },
      ] },
      { type: 'data_table', caption: 'Values', rows: [[{ type: 'raw_text', text: 'Qty' }], [
        { type: 'raw_number', value: 0 }, { type: 'action_cell', element: { type: 'button', text: 'Open', actionId: 'next' } },
      ]] },
    ] },
  ]
  const grid = messageCards({ appId: 'sample', blocks })![0]?.grid
  expect(grid?.rows[1]?.[0]).toMatchObject({ text: '0' })
  expect(grid?.rows[1]?.[1]?.action).toBeUndefined()
})

test('validates media URLs, status and series and limits table content before rendering', () => {
  const cards = messageCards({ blocks: [
    { type: 'carousel', elements: [{ type: 'card', title: 'Help', body: 'Details', hero_image: { image_url: 'javascript:alert()' } }] },
    { type: 'plan', title: 'Review', tasks: [{ status: 'complete', title: 'Approved' }] },
    { type: 'data_visualization', title: 'Compare', chart: { type: 'line', series: [{ name: 'Change', data: [
      { label: 'One', value: -7 }, { label: 'Ignored', value: Infinity },
    ] }] } },
    { type: 'data_table', rows: [Array.from({ length: 50 }, () => ({ type: 'raw_text', text: 'Large' }))] },
  ] })
  expect(cards).toHaveLength(5)
  expect(cards![0]?.url).toBeUndefined()
  expect(cards![2]).toMatchObject({ title: 'Approved', status: 'complete' })
  expect(cards![3]?.series).toEqual([{ name: 'Change', points: [{ label: 'One', value: -7 }] }])
  expect(cards![4]?.grid?.truncated).toBe(true)
  expect(cards![4]?.grid?.rows[0]).toHaveLength(20)
})
