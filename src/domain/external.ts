import { ClientError } from './errors'
import { serverUrl } from './urls'

export type SignInProvider =
  | { kind: 'oauth'; service: string }
  | { kind: 'cas'; url: string; origin: string }

export type Handoff =
  | { kind: 'code'; code: string }
  | { kind: 'login-token'; token: string }
  | { kind: 'cas'; credential: string }
  | { kind: 'resume'; token: string; userId: string }

export function loginLink(server: string, value: string) {
  const raw = value.trim()
  if (raw.length > 4096 || !/^https?:\/\//i.test(raw) || !raw.includes('/login-token/')) return
  try {
    const link = serverUrl(raw)
    const prefix = serverUrl(server) + '/login-token/'
    if (!link.startsWith(prefix)) return
    const token = link.slice(prefix.length)
    if (/^[a-z0-9_-]{1,512}$/i.test(token)) return token
  } catch { return }
}

export function manualCode(server: string, value: string): Handoff {
  const raw = value.trim()
  const invalid = new ClientError('invalid', 'accounts.invalidCodeLink')
  const token = loginLink(server, raw)
  if (token) return { kind: 'login-token', token }
  if (/^[0-9a-f]{64}$/i.test(raw)) return { kind: 'code', code: raw }
  if (raw.length > 4096 || /[\s\\#]/.test(raw)) throw invalid
  try {
    const target = new URL(raw)
    if (serverUrl(raw.split('?')[0]!) !== serverUrl(server) + '/home') throw invalid
    const params = target.searchParams
    const code = params.get('loginCode') ?? ''
    if ([...params.keys()].some(key => !['loginCode', 'loginClient'].includes(key) || params.getAll(key).length !== 1)
      || params.has('loginClient') && !['mobile', 'desktop'].includes(params.get('loginClient')!)
      || !/^[0-9a-f]{64}$/i.test(code)) throw invalid
    return { kind: 'code', code }
  } catch { throw invalid }
}
