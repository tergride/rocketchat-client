import type { AvatarSelection, CustomField, OwnProfile, ProfileApi, ProfilePatch, Verification } from '../domain/profile'
import { ClientError } from '../domain/errors'
import { publicSettings } from './public-settings'
import { proof } from './security'
import { offsetHours } from './json'
import { array, decodeUser, number, object, presence, string, strings, time, type Json } from './decode'
import type { Transport } from './transport'

const keys = [
  'Accounts_AllowUserProfileChange', 'Accounts_AllowRealNameChange', 'Accounts_AllowUsernameChange',
  'Accounts_AllowUserStatusMessageChange', 'Accounts_AllowEmailChange', 'Accounts_AllowUserAvatarChange',
  'Accounts_RequireNameForSignUp', 'Accounts_UserStatus_Enabled', 'Accounts_StatusVisibility_Admin_Enabled',
  'Accounts_StatusVisibility_Enabled', 'Accounts_CustomFields', 'Accounts_AllowPasswordChange',
  'Accounts_AllowInvisibleStatusOption', 'Accounts_AllowPasswordChangeForOAuthUsers', 'Accounts_AvatarExternalProviderUrl',
]

export function customFields(source: unknown, values: Json, enabled: boolean): CustomField[] {
  if (typeof source !== 'string' || !source.trim()) return []
  let metadata: unknown
  try { metadata = JSON.parse(source) } catch { return [] }
  return Object.entries(object(metadata)).flatMap(([name, value]) => {
    if (!name || ['__proto__', 'prototype', 'constructor'].includes(name)) return []
    const info = object(value)
    const options = info.type === 'select' ? [...new Set(strings(info.options))] : undefined
    const disabled = !enabled || info.readOnly === true || info.readonly === true || info.disabled === true ||
      (info.type !== 'text' && !options?.length)
    return [{
      name, label: string(info.label) || name, options, disabled, required: info.required === true,
      minLength: number(info.minLength) || undefined, maxLength: number(info.maxLength) || undefined,
      value: Object.hasOwn(values, name) ? string(values[name]) : string(info.defaultValue),
    }]
  })
}

export function decodeProfile(me: Json, settings: Json[]): OwnProfile {
  const user = decodeUser(me)
  const flags = new Map(settings.map(setting => [setting._id, setting.value]))
  const enabled = (key: string) => flags.get('Accounts_' + key) !== false
  const allowed = enabled('AllowUserProfileChange')
  const allow = (field: string) => allowed && enabled('Allow' + field + 'Change')
  const adminVisibility = flags.get('Accounts_StatusVisibility_Admin_Enabled') === true
  const status = enabled('UserStatus_Enabled') && !(adminVisibility && me.presenceDisabledByAdmin === true)
  const services = object(me.services)
  const hasPassword = object(services.password).exists === true
  const emails = array(me.emails).map(object)
  const email = emails.find(item => item.address === me.email) ?? emails[0]
  const prefs = object(object(me.settings).preferences)
  const expiry = time(me.statusExpiresAt)
  return {
    details: {
      name: string(me.name), username: user.username, nickname: string(me.nickname), bio: string(me.bio),
      email: string(email?.address) || string(me.email),
      phones: array(me.phones).map(object).map(item => ({ number: string(item.number), label: string(item.label) })),
    },
    verified: email?.verified === true,
    utcOffset: offsetHours(me.utcOffset),
    status: presence(me.statusDefault) ?? user.status ?? 'online',
    expiresAt: expiry > Date.now() ? expiry : undefined,
    linked: me.isOAuthUser === true || !!services.gitlab || !!services.github,
    message: user.statusText ?? '',
    hiddenFrom: strings(prefs.statusVisibilityDenied),
    custom: customFields(flags.get('Accounts_CustomFields'), object(me.customFields), allowed),
    requireName: enabled('RequireNameForSignUp'),
    factor: object(services.totp).enabled ? 'totp' : object(services.email2fa).enabled ? 'email' : hasPassword ? 'password' : undefined,
    can: {
      name: allow('RealName'), username: allow('Username'), email: allow('Email'),
      nickname: allowed, bio: allowed, phones: allowed, utcOffset: allowed, status, message: status && enabled('AllowUserStatusMessageChange'),
      invisible: status && enabled('AllowInvisibleStatusOption'),
      visibility: status && adminVisibility && flags.get('Accounts_StatusVisibility_Enabled') === true,
      password: allow('Password') && (hasPassword || flags.get('Accounts_AllowPasswordChangeForOAuthUsers') === true),
      avatar: allow('UserAvatar') && !flags.get('Accounts_AvatarExternalProviderUrl'),
    },
  }
}

export class OwnProfileApi implements ProfileApi {
  constructor(private readonly api: Transport, private readonly userId: string) {}

  async load() {
    const [me, settings] = await Promise.all([this.api.get('me'), publicSettings(this.api, keys)])
    if (me._id !== this.userId) throw new ClientError('expired')
    return decodeProfile(me, settings)
  }

  private async save(payload: Json, verification?: Verification) {
    const factor = await proof(verification)
    const result = await this.api.post('users.updateOwnBasicInfo', payload, factor)
    const user = decodeUser(result.user)
    if (user.id !== this.userId) throw new ClientError('invalid')
    return user
  }

  async update(patch: ProfilePatch, verification?: Verification) {
    if (patch.data.username) {
      const result = await this.api.get('users.checkUsernameAvailability', { username: patch.data.username })
      if (result.result === false) throw new ClientError('conflict', 'accounts.usernameTaken')
    }
    return this.save({ ...patch }, verification)
  }

  async password(password: string, verification?: Verification) {
    await this.save({ data: { newPassword: password } }, verification)
  }

  async suggestions() {
    const { suggestions } = await this.api.get('users.getAvatarSuggestion')
    return Object.values(object(suggestions)).flatMap(value => {
      const row = object(value)
      const service = string(row.service)
      const blob = string(row.blob)
      const contentType = string(row.contentType)
      if (!/^[\w.-]{1,128}$/.test(service) || !/^image\/(?:png|jpeg|gif|webp)$/.test(contentType)
        || !blob.startsWith('data:' + contentType + ';base64,')) return []
      return [{ service, blob, contentType }]
    })
  }

  async avatar(value: AvatarSelection) {
    if (value === null) await this.api.post('users.resetAvatar', { userId: this.userId })
    else if (typeof value === 'string') {
      let url: URL
      try { url = new URL(value) } catch { throw new ClientError('invalid', 'accounts.avatarUrlError') }
      if (url.protocol !== 'https:' || url.username || url.password) throw new ClientError('invalid', 'accounts.avatarUrlError')
      await this.api.post('users.setAvatar', { avatarUrl: url.href })
    } else if (value instanceof File) await this.api.uploadAvatar(value)
    else await this.api.uploadAvatar(new File([value.blob], 'avatar', { type: value.contentType }), value.service)
  }

  async saveOffset(value: number) {
    if (offsetHours(value) === undefined) throw new ClientError('invalid')
    await this.api.post('users.setPreferences', { data: { utcOffset: value } })
  }

  async visibility(usernames: string[]) {
    await this.api.post('users.setPreferences', { data: { statusVisibilityDenied: usernames } })
  }

  async confirmEmail(email: string) {
    await this.api.post('users.sendConfirmationEmail', { email })
  }
}
