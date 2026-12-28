import { inject, type InjectionKey } from 'vue'
import type { ClientApp } from '../../app/store'

export const clientKey: InjectionKey<ClientApp> = Symbol('Rocket.Chat client')

export function useClient() {
  const client = inject(clientKey)
  if (!client) throw new Error('ClientApp must be provided at the application root')
  return client
}
