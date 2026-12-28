import type { RetryHeaders } from '../platform/network'
import { ClientError } from '../domain/errors'

function retryDelay({ date, retryAfter, rateLimitReset }: RetryHeaders, timeToReset: unknown) {
  const now = Date.parse(date ?? '') || Date.now()
  const retry = retryAfter?.trim()
  // Rocket.Chat sends an epoch in milliseconds. Use its clock even when the device is out of sync.
  const wait = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry ?? '') - now
  const reset = rateLimitReset && /^\d+$/.test(rateLimitReset) ? Number(rateLimitReset) - now : NaN
  const delay = [wait, timeToReset, reset].find((ms): ms is number =>
    typeof ms === 'number' && Number.isSafeInteger(ms) && ms >= 0 && ms <= 2147483647)
  return Math.max(1000, delay ?? 15000)
}

export function responseError(status: number, tag: string, login: boolean, headers: RetryHeaders = {}, timeToReset?: unknown) {
  if (/totp-invalid|invalid-totp|invalid-2fa|2fa-invalid/i.test(tag)) return new ClientError('bad-code')
  if (/totp-required|2fa-required|two-factor-required/i.test(tag)) return new ClientError('2fa')
  if (status === 429 || /too-many-requests/i.test(tag)) {
    return new ClientError('rate', undefined, retryDelay(headers, timeToReset))
  }
  if (status >= 500) return new ClientError('server')
  if (status === 401) return new ClientError(login ? 'login' : 'expired')
  if (status === 403 || /not-allowed|not-authorized|action-not-allowed|permission-denied/i.test(tag)) return new ClientError('denied')
  if (/invalid-message|message-not-found|invalid-room|room-not-found|invalid-file/i.test(tag)) return new ClientError('missing')
  if (status === 404 || status === 405) return new ClientError('unsupported')
  if (status === 409 || /duplicate|already-exists|already-taken/i.test(tag)) return new ClientError('conflict')
  if (status === 413 || /size-exceeded|too-large|too-long/i.test(tag)) return new ClientError('large')
  if (status >= 300 && status < 400) return new ClientError('redirect')
  return new ClientError(login ? 'login' : 'invalid', login ? undefined : 'errors.rejected')
}
