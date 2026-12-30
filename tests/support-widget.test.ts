import { describe, expect, it } from 'vitest'
import { period } from '../src/domain/support/reports'
import { endpointOrigin, widgetCode } from '../src/domain/support/widget'
import { deliverySettings, deliveryChanges } from '../src/rocket/support/widget'

describe('Support widget and reports', () => {
  it('only shows the delivery origin and sends changes without repeating secrets', () => {
    const initial = deliverySettings([
      { _id: 'Livechat_webhookUrl', value: 'https://example.test/events?recipient=private', _updatedAt: '2026-01-01' },
      { _id: 'Livechat_secret_token', value: 'exclude-me' },
      { _id: 'Livechat_webhook_on_start', value: true },
      { _id: 'Livechat_http_timeout', value: 5000 },
    ])
    expect(initial).toMatchObject({ origin: 'https://example.test', secret: true, events: { Start: true } })
    expect(JSON.stringify(initial)).not.toMatch(/exclude-me|recipient=private/)
    const next = { timeout: 5000, events: { Start: false, Forward: true } }
    expect(deliveryChanges(initial, next)).toEqual({ LivechatWebhookOnStart: false })
    expect(() => deliveryChanges(initial, { ...next, url: 'https://other.example.test' })).toThrow()
    expect(deliveryChanges(initial, { ...next, token: '' })).toMatchObject({ LivechatSecretToken: '' })
    for (const address of ['mailto:user@example.test', 'file:///path', 'https://u:p@example.test/', '/path']) {
      expect(endpointOrigin(address)).toBe('')
      expect(() => deliveryChanges({ ...initial, secret: false }, { ...next, url: address })).toThrow()
    }
  })

  it('uses the trusted deployment subpath in the widget and keeps server text inside a string', () => {
    const code = widgetCode('https://example.test/sub/</script><script>bad()</script>')
    expect(code.match(/<\/script>/g)).toHaveLength(1)
    expect(widgetCode('https://example.test/sub/')).toContain('"https://example.test/sub/livechat"')
    expect(widgetCode('https://example.test/sub/?key=abc')).toBe('')
  })

  it('distinguishes calendar labels from local instants and rejects impossible dates', () => {
    const start = '2024-02-29'
    expect(period(start, start, 'trends')).toEqual({ start, end: start })
    expect(period(start, start)).toEqual({ start: new Date(2024, 1, 29).toISOString(), end: new Date(2024, 1, 29, 23, 59, 59, 999).toISOString() })
    expect(period('2023-02-29', start)).toBeUndefined()
    expect(period('2024-12-01', start)).toBeUndefined()
  })
})
