import type { Verification } from '../profile'
import type { Presence } from '../model'
import type { AdminPage } from './console'

export interface Preset {
  id: string
  name: string
  status: Presence
}
export interface Visibility {
  id: string
  name: string
  username: string
  message: string
  enabled: boolean
  hidden: string[]
}

export const broadcastSetting = 'Troubleshoot_Disable_Presence_Broadcast'
export interface ServiceStatus { current: number; peak: number; disabled?: boolean }

export interface PresetApi {
  broadcastDisabled(): Promise<boolean | undefined>
  service(): Promise<ServiceStatus>
  enableBroadcast(verification?: Verification): Promise<void>
  users(query: string, offset: number): Promise<AdminPage<Visibility>>
  visibility(item: Visibility, changeMessage: boolean, proof?: Verification): Promise<void>
  list(name: string, offset: number): Promise<AdminPage<Preset>>
  save(item: Preset): Promise<void>
  remove(id: string): Promise<void>
}
