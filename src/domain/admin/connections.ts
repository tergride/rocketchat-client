import type { AdminPage } from './console'
import { ClientError } from '../errors'

export interface OAuthApplication {
  id: string
  name: string
  clientId: string
  redirect: string
  active: boolean
}

export interface MailConnection {
  server: string
  port: number
  secure: boolean
  username: string
  password: string
}

export interface Inbox {
  id: string
  name: string
  email: string
  active: boolean
  description: string
  senderInfo: string
  department: string
  retries: number
  smtp: MailConnection
  imap: MailConnection
}

export function newInbox(): Inbox {
  const connection = (port: number): MailConnection => ({ server: '', port, secure: true, username: '', password: '' })
  return {
    id: '', name: '', email: '', active: false, description: '', senderInfo: '', department: '', retries: 5,
    smtp: connection(465), imap: connection(993),
  }
}

export function sameDestination(next: MailConnection, saved: MailConnection) {
  return next.server === saved.server && next.port === saved.port && next.secure === saved.secure && next.username === saved.username
}

export interface Mailing {
  from: string
  subject: string
  body: string
  query: string
}

export function recipients(raw: string): string {
  if (!raw.trim()) return ''
  try {
    const value: unknown = JSON.parse(raw)
    if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length) return JSON.stringify(value)
  } catch { /* Invalid JSON must never fall back to sending to everyone. */ }
  throw new ClientError('invalid')
}

export interface ConnectionApi {
  apps(): Promise<OAuthApplication[]>
  appSecret(id: string): Promise<string>
  saveApp(item: OAuthApplication): Promise<void>
  removeApp(id: string): Promise<void>
  inboxes(offset: number): Promise<AdminPage<Inbox>>
  saveInbox(item: Inbox): Promise<void>
  removeInbox(id: string): Promise<void>
  testInbox(id: string): Promise<void>
  mail(data: Mailing, dryRun: boolean): Promise<void>
}
