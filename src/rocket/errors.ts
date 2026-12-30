import type { RetryHeaders } from '../platform/network'
import { ClientError } from '../domain/errors'

export function retryDelay({ date, retryAfter, rateLimitReset }: RetryHeaders, timeToReset: unknown) {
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
  if (tag.includes('restricted-workspace')) return new ClientError('denied', 'errors.serverReadOnly')
  if (/error-(?:invalid-invite|invite-(?:expired|invalid|limit)|user-registration-secret)/i.test(tag)) return new ClientError('invalid', 'accounts.badInvite')
  if (tag.includes('error-could-not-save-identity')) return new ClientError('invalid', 'accounts.nameUnavailable')
  if (/error-(?:blocked-username|invalid-username)\b|username-invalid/i.test(tag)) return new ClientError('invalid', 'accounts.invalidUsername')
  if (/error-field-unavailable|username is already in use|email already exists/i.test(tag)) return new ClientError('conflict', 'accounts.signupConflict')
  if (tag.includes('error-comment-is-required')) return new ClientError('invalid', 'support.needComment')
  if (tag.includes('error-tags-must-be-assigned-before-closing-chat')) return new ClientError('invalid', 'support.needTag')
  if (tag.includes('error-transcript-already-requested')) return new ClientError('conflict', 'support.duplicateTranscript')
  if (tag.includes('error-room-already-closed')) return new ClientError('conflict', 'support.alreadyClosed')
  if (tag.includes('error-contact-has-open-rooms')) return new ClientError('conflict', 'support.contactBusy')
  if (/error-token-already-exists/.test(tag)) return new ClientError('conflict', 'security.tokenExists')
  if (/user-last-owner/.test(tag)) return new ClientError('conflict', 'security.ownedRooms')
  if (!login && /error-invalid-password/.test(tag)) return new ClientError('denied', 'security.badPassword')
  if (/error-code-(?:required|invalid)\b/i.test(tag)) return new ClientError('invalid', 'rooms.joinCodeError')
  if (/totp-invalid|invalid-totp|invalid-2fa|2fa-invalid/i.test(tag)) return new ClientError('bad-code')
  if (/totp-required|2fa-required|two-factor-required/i.test(tag)) return new ClientError('2fa')
  if (status === 429 || /too-many-requests/i.test(tag)) {
    return new ClientError('rate', undefined, retryDelay(headers, timeToReset))
  }
  if (status >= 500) return new ClientError('server')
  if (status === 401) return new ClientError(login ? 'login' : 'expired')
  if (tag.includes('error-user-lacks-message-impersonate-permission')) return new ClientError('denied', 'admin.hookBot')
  if (status === 403 || /not-allowed|not-authorized|action-not-allowed|permission-denied/i.test(tag)) return new ClientError('denied')
  if (/invalid-message|message-not-found|invalid-room|room-not-found|invalid-file/i.test(tag)) return new ClientError('missing')
  if (status === 404 || status === 405) return new ClientError('unsupported')
  if (status === 409 || /duplicate|already-exists|already-taken/i.test(tag)) return new ClientError('conflict')
  if (status === 413 || /size-exceeded|too-large|too-long/i.test(tag)) return new ClientError('large')
  if (status >= 300 && status < 400) return new ClientError('redirect')
  return new ClientError(login ? 'login' : 'invalid', login ? undefined : 'errors.rejected')
}
