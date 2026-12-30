import { ClientError } from '../domain/errors'
import { resetSession } from './auth-socket'
import type { Server } from '../domain/model'
import type { Signup } from '../domain/entry'
import { decodeMessages, number } from './decode'
import { customFields } from './profile'
import { publicSettings } from './public-settings'
import { Transport } from './transport'

export class Access {
  private readonly api: Transport
  constructor(private readonly server: Server) { this.api = new Transport(server.url) }

  async invite(token: string) {
    const data = await this.api.post('validateInviteToken', { token })
    if (data.valid !== true) throw new ClientError('invalid', 'accounts.badInvite')
  }

  async fields() {
    const data = await publicSettings(this.api, ['Accounts_CustomFields'])
    return customFields(data.find(row => row._id === 'Accounts_CustomFields')?.value, {}, true)
  }

  async register(form: Signup, secret?: string) {
    const credentials = { username: form.username.trim(), name: form.name.trim(), email: form.email.trim(), pass: form.password }
    if (this.server.setup === 'pending') {
      const parameters = await this.api.get('setupWizard.parameters')
      const state = await publicSettings(this.api, ['Show_Setup_Wizard'])
      if (!Array.isArray(parameters.settings) || !state.some(row => row._id === 'Show_Setup_Wizard' && row.value === 'pending')) {
        throw new ClientError('denied', 'accounts.setupChanged')
      }
      await this.api.post('users.register', credentials)
      return
    }
    const options = this.server.entry
    if (!options?.registration || options.registration === 'secret' && !secret) throw new ClientError('denied')
    await this.api.post('users.register', {
      ...credentials,
      ...(options.registration === 'secret' ? { secret } : {}),
      ...(options.approval && form.reason.trim() ? { reason: form.reason.trim() } : {}),
      ...(Object.keys(form.customFields).length ? { customFields: form.customFields } : {}),
    })
  }

  async resendConfirmation(email: string) {
    if (!this.server.entry?.verify || !email.trim()) throw new ClientError('denied')
    await this.api.post('users.sendConfirmationEmail', { email: email.trim() })
  }

  async forgot(email: string) {
    if (!this.server.entry?.reset) throw new ClientError('denied')
    await this.api.post('users.forgotPassword', { email: email.trim() })
  }

  async verify(token: string) { await this.api.post('users.verifyEmail', { token }) }

  async reset(token: string, password: string) {
    if (!this.server.entry?.reset) throw new ClientError('denied')
    return resetSession(this.server.url, token, password)
  }

  async read(name: string, offset: number) {
    if (!this.server.entry?.guest || !name.trim()) throw new ClientError('denied')
    const data = await this.api.get('channels.anonymousread', { roomName: name.trim(), offset, count: 30 })
    const messages = decodeMessages(data.messages, '')
    const next = offset + messages.length
    if (messages.some(msg => msg.rid !== messages[0]?.rid)) throw new ClientError('invalid')
    return { messages: messages.reverse(), offset: next, more: messages.length > 0 && next < number(data.total) }
  }
}
