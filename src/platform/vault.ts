import { invoke, isTauri } from '@tauri-apps/api/core'

export interface Vault {
  read(slot: string): Promise<string | null>
  write(slot: string, value: string | null): Promise<void>
}

const ephemeral = new Map<string, string>()
export const vault: Vault = {
  async read(slot) {
    return isTauri() ? invoke<string | null>('vault_read', { slot }) : ephemeral.get(slot) ?? null
  },
  async write(slot, value) {
    if (isTauri()) await invoke('vault_write', { slot, value })
    else if (value === null) ephemeral.delete(slot)
    else ephemeral.set(slot, value)
  },
}
