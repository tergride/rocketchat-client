import type { OnlineRegistration, Registration } from '../../domain/admin/setup'
import { ClientError } from '../../domain/errors'
import { number, object, required } from '../json'
import type { Transport } from '../transport'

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

  return { online }
}
