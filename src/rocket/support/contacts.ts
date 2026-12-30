import { ClientError } from '../../domain/errors'
import { fieldKey, type ContactsApi, type Contact, type CustomField, type FieldScope } from '../../domain/support/contacts'
import { array, object, required, rows, string, time, type Json } from '../json'
import { page, pageSize } from '../results'
import type { Transport } from '../transport'

export function fieldValues(data: unknown) {
  return Object.fromEntries(Object.entries(object(data)).filter(([, value]) => typeof value === 'string' || typeof value === 'number')
    .filter(([name]) => fieldKey(name)).map(([key, value]) => [key, String(value)]))
}

function contact(row: Json): Contact {
  const manager = object(row.contactManager)
  return {
    id: required(row._id), name: string(row.name), manager: string(manager._id) || string(row.contactManager),
    managerName: string(manager.name) || string(manager.username), unknown: row.unknown === true, lastChat: time(object(row.lastChat).ts),
    emails: array(row.emails).map(item => string(object(item).address)).filter(Boolean),
    phones: array(row.phones).map(item => string(object(item).phoneNumber)).filter(Boolean),
    fields: fieldValues(row.customFields),
    conflicts: array(row.conflictingFields).map(object).flatMap(entry => {
      const field = string(entry.field)
      if (field === 'name' || field === 'manager' || field.startsWith('customFields.') && fieldKey(field.slice(13))) {
        return [{ field, value: string(entry.value) }]
      }
      return []
    }),
  }
}

function customField(row: Json): CustomField {
  const id = required(row._id)
  if (!fieldKey(id) || row.scope !== 'visitor' && row.scope !== 'room') throw new ClientError('invalid')
  return {
    id, scope: row.scope, label: string(row.label) || id,
    visible: row.visibility === 'visible', required: row.required === true, public: row.public === true, searchable: row.searchable === true,
    type: string(row.type) || 'input', regexp: string(row.regexp), options: string(row.options), defaultValue: string(row.defaultValue),
  }
}

export class Contacts implements ContactsApi {
  constructor(private readonly api: Transport) {}

  async search(query: string, unknown: boolean, offset: number) {
    const data = await this.api.get('omnichannel/contacts.search', { searchText: query.trim(), unknown, offset, count: pageSize })
    return page(data, 'contacts', contact)
  }

  async remove(contactId: string) {
    await this.api.post('omnichannel/contacts.delete', { contactId: required(contactId) })
  }
  async channels(contactId: string) {
    const data = await this.api.get('omnichannel/contacts.channels', { contactId })
    return rows(data.channels).map(row => {
      const visitor = object(row.visitor)
      const source = object(visitor.source)
      const type = string(source.type)
      return {
        name: string(row.name) || string(object(row.details).type) || type, last: time(object(row.lastChat).ts),
        verified: row.verified === true, blocked: row.blocked === true,
      }
    })
  }

  async history(contactId: string, offset: number) {
    const data = await this.api.get('omnichannel/contacts.history', { contactId, offset, count: pageSize })
    return page(data, 'history', row => ({
      rid: required(row._id), title: string(row.fname), source: string(object(row.source).type),
      agent: string(object(row.servedBy).username), time: time(row.closedAt) || time(row.ts), closed: !!row.closedAt,
    }))
  }

  async checkDetails(details: Pick<Contact, 'emails' | 'phones'>, initial: Contact) {
    try {
      for (const field of ['emails', 'phones'] as const) {
        const previous = new Set(initial[field])
        for (const value of details[field]) {
          if (previous.has(value)) continue
          // The server combines supplied fields with AND and treats contactId as an inclusion filter.
          const query = field === 'emails' ? { email: value } : { phone: value }
          const { exists } = await this.api.get('omnichannel/contacts.checkExistence', query)
          if (typeof exists !== 'boolean') throw new ClientError('invalid')
          if (exists) throw new ClientError('conflict', field === 'emails' ? 'support.addressTaken' : 'support.phoneTaken')
        }
      }
    } catch (error) {
      if (!(error instanceof ClientError && error.reason === 'unsupported')) throw error
    }
  }

  async save(item: Contact) {
    const body = {
      name: required(item.name.trim()), emails: item.emails, phones: item.phones,
      contactManager: item.manager || undefined, customFields: fieldValues(item.fields),
    }
    if (item.id) await this.api.post('omnichannel/contacts.update', { contactId: item.id, ...body })
    else await this.api.post('omnichannel/contacts', body)
  }

  async resolve(contactId: string, field: string, value: string) {
    const key = field.startsWith('customFields.') ? field.slice(13) : ''
    if (!fieldKey(key) && field !== 'name' && field !== 'manager') throw new ClientError('invalid')
    await this.api.post('omnichannel/contacts.conflicts', {
      contactId, ...key ? { customFields: { [key]: value } } : field === 'name' ? { name: required(value) } : { contactManager: value },
    })
  }

  async fields(query: string, offset: number) {
    const data = await this.api.get('livechat/custom-fields', { text: query.trim() || undefined, offset, count: pageSize })
    return page(data, 'customFields', customField)
  }

  async form(scope: FieldScope) {
    const result: CustomField[] = []
    let offset = 0
    do {
      const { items, total } = await this.fields('', offset)
      result.push(...items.filter(item => item.scope === scope && item.visible))
      offset += items.length
      if (offset >= total || !items.length) return result
    } while (offset < 1000)
    throw new ClientError('large')
  }

  async saveField(item: CustomField, create: boolean) {
    const { id, visible, ...values } = item
    if (!fieldKey(id) || !item.label.trim()) throw new ClientError('invalid')
    await this.api.post('livechat/custom-fields.save', {
      customFieldId: create ? null : id, customFieldData: { ...values, field: id, visibility: visible ? 'visible' : 'hidden' },
    })
  }

  async removeField(customFieldId: string) {
    await this.api.post('livechat/custom-fields.delete', { customFieldId: required(customFieldId) })
  }
}
