import { getVersion } from '@tauri-apps/api/app'
import { invoke } from '@tauri-apps/api/core'
import { openExternal } from './files'

export interface Offer { version: string; installable: boolean }

export const updates = {
  current: getVersion,
  check: (beta: boolean) => invoke<Offer | null>('check_update', { beta }),
  install: (beta: boolean, version: string) => invoke<void>('install_update', { beta, version }),
  release: (version: string) => openExternal('https://github.com/tergride/rocketchat-client/releases/tag/v' + encodeURIComponent(version)),
}
