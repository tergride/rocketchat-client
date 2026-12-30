import { ClientError, problem } from '../domain/errors'
import type { Handoff, SignInProvider } from '../domain/external'
import type { Auth } from '../domain/model'
import { loopback } from '../domain/urls'
import { casSession, oneTimeSession } from './auth-socket'
import { array, object, string } from './json'
import { Transport } from './transport'

function casProvider(server: string, value: string): SignInProvider | undefined {
  if (!value || value.length > 4096 || /[\s\\#]/.test(value)) return
  try {
    const url = new URL(value)
    if (url.username || url.password || ['tauri.localhost', 'ipc.localhost'].includes(url.hostname) ||
      [...url.searchParams.keys()].some(key => key.toLowerCase() === 'service')) return
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback(url) && url.origin === new URL(server).origin)) return
    return { kind: 'cas', url: url.href, origin: url.origin }
  } catch { return }
}

export function signInProviders(server: string, data: unknown): SignInProvider[] {
  const available = new Map<string, SignInProvider>()
  for (const raw of array(data)) {
    const row = object(raw)
    const name = string(row.service)
    if (row.showButton === false || row.enabled === false || !/^[a-z0-9_-]{1,80}$/i.test(name) ||
        /^(?:ldap|saml|password|resume)$/i.test(name) || available.has(name)) continue
    const provider: SignInProvider | undefined = name.toLowerCase() === 'cas'
      ? casProvider(server, string(row.login_url)) : { kind: 'oauth', service: name }
    if (provider) available.set(name, provider)
  }
  return [...available.keys()].sort().map(key => available.get(key)!)
}

export async function providers(server: string) {
  const data = await new Transport(server).get('service.configurations')
  return signInProviders(server, data.configurations)
}

export async function redeem(server: string, grant: Handoff, otp?: string): Promise<Auth> {
  const invalid = new ClientError('login', 'accounts.ssoRejected')
  const valid = (value: string) => typeof value === 'string' && /^[a-z0-9_-]{1,512}$/i.test(value)
  if (grant.kind === 'login-token' && valid(grant.token)) {
    // The server consumes the link before checking TOTP. Retrying this grant cannot complete the challenge.
    try { return await oneTimeSession(server, grant.token, otp) }
    catch (error) {
      if (['2fa', 'bad-code'].includes(problem(error).reason)) throw new ClientError('login', 'accounts.spentLink')
      throw error
    }
  }
  if (grant.kind === 'cas' && valid(grant.credential)) return casSession(server, grant.credential)
  if (grant.kind === 'resume' && valid(grant.token) && valid(grant.userId)) return { token: grant.token, userId: grant.userId }
  if (grant.kind !== 'code' || !/^[0-9a-f]{64}$/i.test(grant.code)) throw invalid
  try {
    const data = await new Transport(server).post('loginCode.redeem', { code: grant.code })
    const userId = string(data.userId)
    const token = string(data.loginToken)
    if (!valid(userId) || !valid(token)) throw invalid
    return { token, userId }
  } catch (error) {
    if (['invalid', 'expired', 'denied', 'login'].includes(problem(error).reason)) throw invalid
    throw error
  }
}
