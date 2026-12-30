import { ClientError } from '../../domain/errors'
import { recipients, sameDestination, type ConnectionApi, type Inbox, type MailConnection, type Mailing, type OAuthApplication } from '../../domain/admin/connections'
import { number, object, rows, required, string, strings, type Json } from '../json'
import type { Transport } from '../transport'
import { page, pageSize, segment } from './common'

function connection(data: Json): MailConnection {
  return {
    server: string(data.server), port: number(data.port), secure: data.secure === true,
    username: string(data.username), password: '',
  }
}

function inbox(row: Json): Inbox {
  const imap = object(row.imap)
  return {
    id: required(row._id), name: string(row.name), email: string(row.email), active: row.active === true,
    description: string(row.description), senderInfo: string(row.senderInfo), department: string(row.department),
    smtp: connection(object(row.smtp)), imap: connection(imap), retries: typeof imap.maxRetries === 'number' ? imap.maxRetries : 5,
  }
}

function transport(input: MailConnection, previous?: Json) {
  const value = { ...input, server: input.server.trim(), username: input.username.trim() }
  if (!value.server || !Number.isInteger(value.port) || value.port < 1 || value.port > 65535) throw new ClientError('invalid')
  if (previous && !value.password) {
    // Never replay the original credential to a different host, port, user or TLS mode.
    if (!sameDestination(value, connection(previous))) throw new ClientError('invalid')
    value.password = string(previous.password)
  }
  return value
}

export class Connections implements ConnectionApi {
  constructor(private readonly api: Transport) {}

  async apps() {
    const result = await this.api.get('oauth-apps.list')
    return rows(result.oauthApps).map(row => ({
      id: required(row._id), name: required(row.name), clientId: string(row.clientId), active: row.active === true,
      redirect: (Array.isArray(row.redirectUri) ? strings(row.redirectUri) : string(row.redirectUri).split(',')).join('\n'),
    }))
  }
  async appSecret(id: string) {
    const result = await this.api.get('oauth-apps.get', { _id: id })
    return required(object(result.oauthApp).clientSecret)
  }
  async saveApp(item: OAuthApplication) {
    const name = item.name.trim()
    const redirectUri = item.redirect.trim()
    if (!name || !redirectUri) throw new ClientError('invalid')
    const body = { name, active: item.active, redirectUri }
    if (item.id) await this.api.post('oauth-apps.update', { ...body, appId: item.id })
    else await this.api.post('oauth-apps.create', body)
  }
  async removeApp(id: string) { await this.api.post('oauth-apps.delete', { appId: id }) }

  async inboxes(offset: number) {
    return page(await this.api.get('email-inbox.list', { count: pageSize, offset }), 'emailInboxes', inbox)
  }
  private async checkAddress(email: string, id: string) {
    try {
      const { emailInbox } = await this.api.get('email-inbox.search', { email })
      if (emailInbox !== null && required(object(emailInbox)._id) !== id) {
        throw new ClientError('conflict', 'admin.inboxTaken')
      }
    } catch (error) {
      // Older servers can enforce uniqueness at submission without exposing the lookup.
      if (!(error instanceof ClientError && error.reason === 'unsupported')) throw error
    }
  }

  async saveInbox(item: Inbox) {
    const { id, name, active, description, senderInfo, department, retries } = item
    const email = item.email.trim()
    if (!name.trim() || !email || !Number.isInteger(retries) || retries < 0) throw new ClientError('invalid')
    const previous = item.id && (!item.smtp.password || !item.imap.password) ? await this.api.get('email-inbox/' + segment(item.id)) : undefined
    if (previous && previous._id !== item.id) throw new ClientError('conflict')
    if (previous?.email !== email) await this.checkAddress(email, id)
    await this.api.post('email-inbox', {
      _id: id || undefined, name: name.trim(), email, active, description, senderInfo, department,
      smtp: transport(item.smtp, previous && object(previous.smtp)),
      imap: { ...transport(item.imap, previous && object(previous.imap)), maxRetries: retries },
    })
  }
  async removeInbox(id: string) { await this.api.remove('email-inbox/' + segment(id)) }
  async testInbox(id: string) { await this.api.post('email-inbox.send-test/' + segment(id)) }

  async mail(data: Mailing, dryRun: boolean) {
    if (!data.from.trim() || !data.subject.trim() || !data.body.includes('[unsubscribe]')) throw new ClientError('invalid')
    await this.api.post('mailer', {
      from: data.from.trim(), subject: data.subject, body: data.body, dryrun: dryRun, query: recipients(data.query) || undefined,
    })
  }
}
