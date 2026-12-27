import { invoke, isTauri } from '@tauri-apps/api/core'
import type { Auth } from '../domain/model'
import { ClientError } from '../rocket/errors'
import { serverUrl } from '../rocket/urls'

const utf8 = new TextEncoder()
const fromUtf8 = new TextDecoder()
const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('')

export const digest = async (value: string) => hex(await crypto.subtle.digest('SHA-256', utf8.encode(value)))
export const accountKey = (server: string, userId: string) => digest(JSON.stringify([serverUrl(server), userId]))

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

export class Credentials {
  constructor(readonly account: string, private store: Vault = vault) {}

  private slot(kind: 'token' | 'key') {
    return digest('rcclient:v1:' + kind + ':' + this.account)
  }

  async token(userId: string): Promise<Auth | undefined> {
    const token = await this.store.read(await this.slot('token'))
    if (token) return { userId, token }
  }

  async saveToken(token: string | null) { await this.store.write(await this.slot('token'), token) }
  async removeKey() { await this.store.write(await this.slot('key'), null) }

  async encryptionKey(create: boolean): Promise<CryptoKey> {
    const slot = await this.slot('key')
    let value = await this.store.read(slot)
    if (!value && create) {
      value = hex(crypto.getRandomValues(new Uint8Array(32)).buffer)
      await this.store.write(slot, value)
    }
    if (!value || !/^[0-9a-f]{64}$/.test(value)) throw new ClientError('storage', 'Ключ локальной истории недоступен.')
    const bytes = Uint8Array.from(value.match(/../g)!, pair => parseInt(pair, 16))
    try {
      return await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt'])
    } finally { bytes.fill(0) }
  }
}

export interface Sealed {
  iv: Uint8Array<ArrayBuffer>
  data: ArrayBuffer
}

export async function seal(key: CryptoKey, address: string, value: unknown): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const params = { name: 'AES-GCM', iv, additionalData: utf8.encode(address) }
  const encoded = utf8.encode(JSON.stringify(value))
  return { iv, data: await crypto.subtle.encrypt(params, key, encoded) }
}

export async function unseal<T>(key: CryptoKey, address: string, payload: Sealed): Promise<T> {
  const params = { name: 'AES-GCM', iv: payload.iv, additionalData: utf8.encode(address) }
  try {
    const bytes = await crypto.subtle.decrypt(params, key, payload.data)
    return JSON.parse(fromUtf8.decode(bytes)) as T
  } catch {
    throw new ClientError('storage', 'Не удалось прочитать защищённые данные. Оригиналы оставлены на устройстве.')
  }
}
