import { ClientError } from '../domain/errors'
import { number, rows, type Json } from './json'
import type { Results } from '../domain/results'

export const pageSize = 25

export function page<T>(data: Json, key: string, convert: (row: Json) => T): Results<T> {
  const items = rows(data[key]).map(convert)
  return { items, total: Math.max(items.length, number(data.total)) }
}

export function segment(id: string) {
  if (!id || id.length > 512 || id === '.' || id === '..' || /[/?#%\\\s]/.test(id)) throw new ClientError('invalid')
  return encodeURIComponent(id)
}
