import type { OwnershipChange } from './security'
import type { TextKey } from '../i18n/catalog'

export type Reason = 'offline' | 'redirect' | 'denied' | 'expired' | 'unsupported' | 'invalid' | 'large'
  | 'rate' | 'server' | 'login' | '2fa' | 'bad-code' | 'missing' | 'missing-upload' | 'cancel' | 'storage' | 'conflict' | 'invalid-server'

const descriptions: Record<Reason, TextKey> = {
  offline: 'errors.offline',
  redirect: 'errors.redirect',
  denied: 'errors.denied',
  expired: 'errors.expired',
  unsupported: 'errors.unsupported',
  invalid: 'errors.invalid',
  large: 'errors.large',
  rate: 'errors.rate',
  server: 'errors.server',
  login: 'errors.login',
  '2fa': 'errors.secondFactor',
  'bad-code': 'errors.badCode',
  missing: 'errors.missing',
  'missing-upload': 'errors.missingUpload',
  cancel: 'errors.cancel',
  storage: 'errors.storage',
  conflict: 'errors.conflict',
  'invalid-server': 'errors.invalidServer',
}

export class ClientError extends Error {
  readonly key: TextKey
  ownership?: OwnershipChange
  factor?: 'email' | 'totp' | 'password'
  constructor(public readonly reason: Reason, explanation?: TextKey, public readonly retryMs?: number) {
    super(explanation ?? descriptions[reason])
    this.key = explanation ?? descriptions[reason]
  }
}

export function problem(error: unknown) {
  if (error instanceof ClientError) return error
  if (error instanceof DOMException) {
    if (error.name === 'AbortError') return new ClientError('cancel')
    if (error.name === 'QuotaExceededError') return new ClientError('storage', 'errors.saveData')
  }
  switch (error) {
    case 'file-too-large':
    case 'response-too-large': return new ClientError('large')
    case 'redirect': return new ClientError('redirect')
    case 'invalid-server':
    case 'invalid-path': return new ClientError('invalid-server')
    case 'denied': return new ClientError('denied')
    case 'not-found': return new ClientError('missing')
    case 'cancelled': return new ClientError('cancel')
    case 'invalid-upload': return new ClientError('invalid', 'errors.invalidUpload')
    case 'save-error': return new ClientError('storage', 'errors.saveFailed')
    case 'upload-error': return new ClientError('storage', 'errors.uploadFailed')
    case 'busy': return new ClientError('rate', 'errors.busy', 5000)
    default: return new ClientError('offline')
  }
}
