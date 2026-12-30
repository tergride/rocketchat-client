import { invoke } from '@tauri-apps/api/core'
import type { Handoff, SignInProvider } from '../domain/external'
import { ClientError } from '../domain/errors'
import { android, isTauri } from './device'

export const supportsLoginWindow = !android && isTauri()

export function loginWindow(server: string, provider?: SignInProvider) {
  if (!supportsLoginWindow) throw new ClientError('unsupported')
  const id = crypto.randomUUID().replaceAll('-', '')
  const target = provider?.kind === 'cas'
    ? { kind: 'cas', url: provider.url, credential: crypto.randomUUID().replaceAll('-', '') }
    : provider
  const result = invoke<Handoff>('open_login_window', { server, provider: target, id }).catch((error: unknown) => {
    if (error === 'cancel') throw new ClientError('cancel')
    throw new ClientError('login', error === 'login-timeout' ? 'accounts.ssoTimeout' : 'accounts.windowFailed')
  })
  const close = () => { void invoke<void>('close_login_window', { id }).catch(() => undefined) }
  return { result, close }
}
