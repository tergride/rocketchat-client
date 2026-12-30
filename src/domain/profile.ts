import type { Presence, User } from './model'

export interface ContactNumber { number: string; label?: string }
export interface OwnDetails {
  name: string
  username: string
  email: string
  nickname: string
  bio: string
  phones: ContactNumber[]
}
export interface CustomField {
  name: string
  label: string
  value: string
  options?: string[]
  required: boolean
  disabled: boolean
  minLength?: number
  maxLength?: number
}
export interface OwnProfile {
  details: OwnDetails
  custom: CustomField[]
  verified: boolean
  utcOffset?: number
  status: Presence
  expiresAt?: number
  linked: boolean
  message: string
  hiddenFrom: string[]
  requireName: boolean
  can: Record<keyof OwnDetails | 'avatar' | 'status' | 'message' | 'password' | 'invisible' | 'visibility' | 'utcOffset', boolean>
  factor?: Verification['method']
}
export interface Verification { method: 'email' | 'totp' | 'password'; code: string }
export interface ProfilePatch {
  data: Partial<OwnDetails>
  customFields?: Record<string, string>
}
export interface AvatarSuggestion { service: string; blob: string; contentType: string }
export type AvatarSelection = File | string | AvatarSuggestion | null
export interface ProfileApi {
  load(): Promise<OwnProfile>
  update(patch: ProfilePatch, verification?: Verification): Promise<User>
  password(password: string, verification?: Verification): Promise<void>
  suggestions(): Promise<AvatarSuggestion[]>
  avatar(value: AvatarSelection): Promise<void>
  saveOffset(value: number): Promise<void>
  visibility(usernames: string[]): Promise<void>
  confirmEmail(email: string): Promise<void>
}

export function registrationFields(fields: CustomField[]) {
  const editable = fields.filter(field => !field.disabled && (field.required || field.value))
  return Object.fromEntries(editable.map(field => [field.name, field.value]))
}

export function profileChanges(original: OwnProfile, draft: OwnProfile): ProfilePatch {
  const { can, details } = original
  const patch: ProfilePatch = { data: {} }
  for (const key of ['name', 'username', 'email', 'nickname', 'bio'] as const) {
    if (can[key] && draft.details[key] !== details[key]) patch.data[key] = draft.details[key].trim()
  }
  if (can.phones && JSON.stringify(details.phones) !== JSON.stringify(draft.details.phones)) {
    patch.data.phones = draft.details.phones.map(({ number, label }) => ({
      number: number.replace(/\s/g, ''), ...(label?.trim() && { label: label.trim() }),
    }))
  }
  // Rocket.Chat validates all required fields and select values as a group.
  if (original.custom.some((field, i) => !field.disabled && field.value !== draft.custom[i]?.value)) {
    patch.customFields = Object.fromEntries(original.custom.map((field, i) =>
      [field.name, field.disabled ? field.value : draft.custom[i]?.value ?? field.value]))
  }
  return patch
}
