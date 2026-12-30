import type { Verification } from '../profile'

export interface SetupChoice { value: string; label: string }

export interface Organization {
  name: string
  email: string
  industry: string
  size: string
  country: string
}

export interface SetupParameters {
  organization: Organization
  registered: boolean
  countries: SetupChoice[]
  industries: SetupChoice[]
  sizes: SetupChoice[]
}

export interface RegistrationConsent {
  organization: Organization
  approved: true
  marketing: boolean
}

export interface OnlineRegistration {
  code: string
  interval: number
  expiresAt: number
  confirmed(): Promise<boolean>
}

export interface Registration {
  online(resend: boolean): Promise<OnlineRegistration>
  offline(): Promise<string>
  applyOffline(token: string): Promise<void>
}

export interface SetupApi {
  consent(data: RegistrationConsent, proof?: Verification): Promise<Registration>
  read(): Promise<SetupParameters>
  save(data: Organization, proof?: Verification): Promise<void>
  finish(proof?: Verification): Promise<void>
}
