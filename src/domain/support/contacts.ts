import { ClientError } from '../errors'
import type { Results } from '../results'

export type FieldScope = 'room' | 'visitor'
export interface CustomField {
  id: string
  label: string
  scope: FieldScope
  visible: boolean
  searchable: boolean
  required: boolean
  public: boolean
  regexp: string
  type: string
  defaultValue: string
  options: string
}
export function blankField(): CustomField {
  return {
    id: '', label: '', scope: 'visitor', type: 'input', visible: true, required: false, public: false,
    regexp: '', options: '', searchable: false, defaultValue: '',
  }
}
export const fieldKey = (key: string) => /^[\w-]+$/.test(key) && !['__proto__', 'constructor', 'prototype'].includes(key)
export interface Contact {
  id: string
  name: string
  emails: string[]
  phones: string[]
  manager: string
  managerName: string
  fields: Record<string, string>
  conflicts: { field: string; value: string }[]
  unknown: boolean
  lastChat: number
}
export interface PastConversation {
  rid: string
  title: string
  source: string
  time: number
  closed: boolean
  agent: string
}
export interface ContactChannel {
  name: string
  verified: boolean
  blocked: boolean
  last: number
}

export function newContact(): Contact {
  return {
    id: '', name: '', emails: [], phones: [], manager: '', managerName: '', conflicts: [],
    fields: {}, lastChat: 0, unknown: false,
  }
}

export function contactDetails(emailList: string, phoneList: string) {
  const values = (text: string) => text.split(',').map(value => value.trim()).filter(Boolean)
  const emails = values(emailList)
  const phones = values(phoneList)
  if (emails.some(value => !/^[^@\s]+@[^@\s]+$/.test(value))) throw new ClientError('invalid', 'support.invalidAddress')
  if (new Set(emails).size !== emails.length) throw new ClientError('invalid', 'support.repeatAddress')
  if (new Set(phones).size !== phones.length) throw new ClientError('invalid', 'support.repeatPhone')
  return { emails, phones }
}

export interface ContactsApi {
  search(query: string, unknown: boolean, offset: number): Promise<Results<Contact>>
  history(contactId: string, offset: number): Promise<Results<PastConversation>>
  remove(contactId: string): Promise<void>
  channels(contactId: string): Promise<ContactChannel[]>
  checkDetails(details: Pick<Contact, 'emails' | 'phones'>, initial: Contact): Promise<void>
  save(item: Contact): Promise<void>
  resolve(contactId: string, field: string, value: string): Promise<void>
  fields(query: string, offset: number): Promise<Results<CustomField>>
  form(scope: FieldScope): Promise<CustomField[]>
  saveField(item: CustomField, create: boolean): Promise<void>
  removeField(id: string): Promise<void>
}
