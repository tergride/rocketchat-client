import type { Verification } from './profile'

export type AccessStep = 'username' | 'password' | 'factor'

export interface PasswordRules {
  min: number
  max: number
  lower: boolean
  upper: boolean
  digit: boolean
  special: boolean
  repeat: number
}

export interface AccountRules {
  email: boolean
  totp: boolean
  allowDelete?: boolean
  allowExport?: boolean
  password?: PasswordRules
}

export interface FactorState {
  email: boolean
  totp: boolean
  mandatory: boolean
  remaining?: number
}

export interface PersonalToken {
  name: string
  created: number
  suffix: string
  bypass: boolean
}

export type TokenAction = 'create' | 'regenerate' | 'revoke'

export interface DataArchive {
  path?: string
  queued: number
  failed: boolean
}

export interface OwnershipChange { remove: string[]; transfer: string[] }

export interface SecurityApi {
  logoutOthers(): Promise<void>
  tokens(): Promise<PersonalToken[]>
  changeToken(action: TokenAction, name: string, verification?: Verification): Promise<string | undefined>
  archive(full: boolean): Promise<DataArchive>
  hasPassword(): Promise<boolean>
  deleteAccount(passwordOrUsername: string, relinquish: boolean): Promise<OwnershipChange | undefined>
  factors(): Promise<FactorState>
  email(enable: boolean, verification?: Verification): Promise<void>
  begin(verification?: Verification): Promise<{ secret: string; url: string }>
  confirm(code: string, verification?: Verification): Promise<string[]>
  disable(code: string): Promise<void>
  regenerate(code: string): Promise<string[]>
  usernameSuggestion(): Promise<string>
  username(username: string, fields: Record<string, string>): Promise<void>
}
