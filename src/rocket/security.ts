import type { Verification } from '../domain/profile'
import type { AccessStep, AccountRules, SecurityApi, TokenAction } from '../domain/security'
import { ClientError } from '../domain/errors'
import { digest } from '../domain/digest'
import { number, object, required, rows, string, strings, time, type Json } from './decode'
import type { Transport } from './transport'
import { RoleDirectory } from './role-directory'

export const securityKeys = [
  'Accounts_AllowDeleteOwnAccount', 'UserData_EnableDownload',
  'Accounts_TwoFactorAuthentication_Enabled', 'Accounts_TwoFactorAuthentication_By_Email_Enabled',
  'Accounts_TwoFactorAuthentication_By_TOTP_Enabled',
  ...['Enabled', 'MinLength', 'MaxLength', 'ForbidRepeatingCharacters', 'ForbidRepeatingCharactersCount',
    'AtLeastOneLowercase', 'AtLeastOneUppercase', 'AtLeastOneNumber', 'AtLeastOneSpecialCharacter',
  ].map(key => 'Accounts_Password_Policy_' + key),
]

function methods(me: Json) {
  const services = object(me.services)
  return { email: object(services.email2fa).enabled === true, totp: object(services.totp).enabled === true }
}

export async function proof(verification?: Verification) {
  if (!verification) return
  const { method, code } = verification
  return { method, code: method === 'password' ? await digest(code) : code.trim() }
}

function codes(result: Json) {
  const values = strings(result.codes)
  if (!values.length) throw new ClientError('invalid')
  return values
}

export class AccountSecurity implements SecurityApi {
  constructor(private readonly api: Pick<Transport, 'get' | 'post'>, private readonly userId: string,
    private readonly directory = new RoleDirectory(api)) {}

  async logoutOthers() {
    await this.api.post('users.logoutOtherClients')
  }

  async tokens() {
    const data = await this.api.get('users.getPersonalAccessTokens')
    return rows(data.tokens).map(row => ({
      name: required(row.name), created: time(row.createdAt), suffix: string(row.lastTokenPart).slice(-6),
      bypass: row.bypassTwoFactor === true,
    }))
  }

  async changeToken(action: TokenAction, name: string, verification?: Verification) {
    if (!name.trim()) throw new ClientError('invalid')
    const method = { create: 'generate', regenerate: 'regenerate', revoke: 'remove' }[action]
    const result = await this.api.post('users.' + method + 'PersonalAccessToken', {
      tokenName: action === 'create' ? name.trim() : name,
    }, await proof(verification))
    return action === 'revoke' ? undefined : required(result.token)
  }

  async archive(full: boolean) {
    const result = await this.api.get('users.requestDataDownload', { fullExport: String(full) })
    const path = string(result.url)
    if (path && !/^\/data-export\/[\w-]{1,180}$/.test(path)) throw new ClientError('invalid')
    return {
      path: path || undefined, queued: Math.max(0, number(result.pendingOperationsBeforeMyRequest)),
      failed: ['error', 'failed'].includes(string(object(result.exportOperation).status)),
    }
  }

  async hasPassword() {
    const me = await this.api.get('me')
    if (me._id !== this.userId) throw new ClientError('expired')
    return object(object(me.services).password).exists === true
  }

  async deleteAccount(passwordOrUsername: string, relinquish: boolean) {
    if (!passwordOrUsername) throw new ClientError('denied')
    try {
      await this.api.post('users.deleteOwnAccount', { password: await digest(passwordOrUsername), confirmRelinquish: relinquish })
    } catch (error) {
      if (error instanceof ClientError && error.ownership && !relinquish) return error.ownership
      throw error
    }
  }

  private async mandatory(me: Json) {
    const roles = strings(me.roles)
    if (!roles.length) return false
    return (await this.directory.read()).some(role => role.mandatory2fa === true && roles.includes(string(role._id)))
  }

  async required(me: Json, rules?: AccountRules): Promise<AccessStep | undefined> {
    if (me._id !== this.userId) throw new ClientError('expired')
    if (!string(me.username).trim()) return 'username'
    if (me.requirePasswordChange === true) return 'password'
    if (!rules?.totp && !rules?.email) return
    const enabled = methods(me)
    if (rules.totp && enabled.totp || rules.email && enabled.email) return
    if (await this.mandatory(me)) return 'factor'
  }

  async factors() {
    const me = await this.api.get('me')
    if (me._id !== this.userId) throw new ClientError('expired')
    const enabled = methods(me)
    const remaining = enabled.totp ? number((await this.api.get('users.totpCodesRemaining')).remaining) : undefined
    return { ...enabled, mandatory: await this.mandatory(me), remaining }
  }

  async usernameSuggestion() {
    return string((await this.api.get('users.getUsernameSuggestion')).result)
  }

  async username(username: string, fields: Record<string, string>) {
    const result = await this.api.post('users.updateOwnBasicInfo', { data: { username }, customFields: fields })
    if (object(result.user)._id !== this.userId) throw new ClientError('invalid')
  }

  async email(enable: boolean, verification?: Verification) {
    await this.api.post(enable ? 'users.2fa.enableEmail' : 'users.2fa.disableEmail', {}, await proof(verification))
  }

  async begin(verification?: Verification) {
    const result = await this.api.post('users.enableTotp', {}, await proof(verification))
    const url = required(result.url)
    if (!url.startsWith('otpauth://totp/') || url.length > 2048) throw new ClientError('invalid')
    return { secret: required(result.secret), url }
  }

  async confirm(code: string, verification?: Verification) {
    return codes(await this.api.post('users.validateTotp', { code: code.trim() }, await proof(verification)))
  }

  async disable(code: string) {
    const result = await this.api.post('users.disableTotp', { code: code.trim() })
    if (result.disabled !== true) throw new ClientError('bad-code')
  }

  async regenerate(code: string) {
    return codes(await this.api.post('users.regenerateTotpCodes', { code: code.trim() }))
  }
}
