import type { Transport } from './transport'
import { rows, string, type Json } from './decode'
import { ClientError } from '../domain/errors'

export async function publicSettings(api: Pick<Transport, 'get'>, keys: readonly string[]) {
  const unique = [...new Set(keys)]
  const result: Json[] = []
  const seen = new Set<string>()
  while (result.length < unique.length) {
    const page = await api.get('settings.public', {
      _id: unique.join(','), count: Math.min(unique.length, 100), offset: result.length, sort: JSON.stringify({ _id: 1 }),
    })
    const entries = rows(page.settings)
    const previous = seen.size
    for (const row of entries) {
      const key = string(row._id)
      if (!key || seen.has(key)) continue
      result.push(row)
      seen.add(key)
    }
    if (typeof page.total !== 'number' || result.length >= page.total) break
    if (!entries.length || previous === seen.size) throw new ClientError('invalid')
  }
  return result
}
