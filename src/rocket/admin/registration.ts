import type { OnlineRegistration, Registration } from '../../domain/admin/setup'
import { decode64 } from '../../domain/base64'
import { ClientError } from '../../domain/errors'
import { number, object, required, string } from '../json'
import type { Transport } from '../transport'

function offlineToken(input: string) {
  const token = input.trim()
  const invalid = () => new ClientError('invalid', 'organization.badRegistration')
  if (!token || token.length > 4 * 1024 * 1024) throw invalid()
  // The server starts saving credentials before applying the license. Reject incomplete pastes first.
  try {
    const data = object(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decode64(token))))
    const keys = ['workspaceId', 'client_name', 'client_id', 'client_secret', 'publicKey', 'registration_client_uri']
    for (const key of keys) if (!string(data[key]).trim()) throw invalid()
    if (!Number.isSafeInteger(data.client_secret_expires_at) || !string(object(data.licenseData).license)) throw invalid()
    return token
  } catch { throw invalid() }
}

export function registration(api: Transport, email: string, ensureCurrent: () => Promise<void>): Registration {
  async function online(resend: boolean): Promise<OnlineRegistration> {
    await ensureCurrent()
    const result = await api.post('cloud.createRegistrationIntent', { email, resend })
    const data = object(result.intentData)
    const device = required(data.device_code)
    const code = required(data.user_code)
    const lifetime = number(data.expires_in)
    if (device.length > 4096 || code.length > 128 || /[\p{Cc}\p{Cf}]/u.test(code) || lifetime <= 0) throw new ClientError('invalid')
    const expiresAt = Date.now() + Math.min(lifetime, 86400) * 1000
    return {
      code, expiresAt, interval: Math.max(number(data.interval), 5) * 1000,
      async confirmed() {
        if (Date.now() >= expiresAt) throw new ClientError('invalid', 'organization.expired')
        const poll = object((await api.get('cloud.confirmationPoll', { deviceCode: device })).pollData)
        if (poll.status === 'authorization_pending') return false
        if (poll.successful !== true) throw new ClientError('invalid', 'organization.rejected')
        // The confirmation response can include server credentials. Only the server consumes them.
        return true
      },
    }
  }

  return {
    online,
    async offline() {
      await ensureCurrent()
      const key = required((await api.get('cloud.workspaceRegisterData')).registerData)
      if (key.length > 4 * 1024 * 1024 || !/^[a-zA-Z0-9+/]+=*$/.test(key)) throw new ClientError('invalid')
      return key
    },
    async applyOffline(input) {
      const cloudBlob = offlineToken(input)
      await ensureCurrent()
      await api.post('cloud.manualRegister', { cloudBlob })
    },
  }
}
