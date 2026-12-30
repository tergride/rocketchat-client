import { ClientError } from './errors'
import { serverUrl } from './urls'

export interface Signup {
  username: string
  name: string
  email: string
  password: string
  reason: string
  customFields: Record<string, string>
}

export type EntryLink = { type: 'invite' | 'reset-password' | 'register' | 'verify-email' | 'channel'; value: string }

export function entryAddress(input: string): { server: string; link?: EntryLink } {
  const trimmed = input.trim()
  const match = /^(.*?)\/(?:#\/)?(invite|enroll-account|reset-password|register|verify-email|channel)\/([^/?#]+)\/?$/.exec(trimmed)
  if (!match) {
    if (/\/(?:#\/)?(?:invite|enroll-account|reset-password|register|verify-email)\//i.test(trimmed)) throw new ClientError('invalid-server')
    return { server: serverUrl(trimmed) }
  }
  const server = serverUrl(match[1]!)
  let value: string
  try { value = decodeURIComponent(match[3]!) } catch { throw new ClientError('invalid-server') }
  const type = match[2] === 'enroll-account' ? 'reset-password' : match[2] as EntryLink['type']
  if (value.length > 512 || /[/\\?#\s\u0000-\u001f]/.test(value) || value === '.' || value === '..') throw new ClientError('invalid-server')
  return { server, link: { type, value } }
}

export function invitation(server: string, href: string) {
  if (!href.includes('/invite/')) return
  try {
    const { server: origin, link } = entryAddress(href)
    if (origin === serverUrl(server) && link?.type === 'invite') return link.value
  } catch { return }
}
