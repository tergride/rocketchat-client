import { ClientError } from '../errors'

export type ImportPhase = 'new' | 'loading' | 'ready' | 'importing' | 'done' | 'error' | 'canceled' | 'unknown'
export type ImportOperation = {
  id: string
  key: string
  name: string
  date: number
  phase: ImportPhase
  reviewable: boolean
  total: number
  completed: number
  errors: number
  count: { users: number; channels: number; contacts: number; messages: number }
}
export type ImportSource = { type: 'upload'; file: File } | { type: 'url' | 'path'; value: string }
export type Importer = { name: string; key: string }
export type ImportItem = { id: string; label: string; detail: string; selected: boolean }
export const importKinds = ['users', 'channels', 'contacts'] as const
export type ImportKind = typeof importKinds[number]
export type ImportSelection = Record<ImportKind, ImportItem[]> & { messages: number }
export type PendingKind = 'files' | 'avatars'

export const canDiscard = (operation: ImportOperation) => ['new', 'loading', 'ready'].includes(operation.phase)
export const canPrepare = (operation?: ImportOperation) => !operation || ['done', 'error', 'canceled'].includes(operation.phase)
export function selectedRecords(items: ImportItem[]) {
  const ids = items.filter(item => item.selected).map(item => item.id)
  return items.length && ids.length === items.length ? { all: true } :
    { all: false, list: items.length ? ids : undefined }
}
export function checkedSource(input: ImportSource, limit: number) {
  if (input.type === 'upload') {
    if (!input.file.size || !input.file.name || /[\\/\u0000-\u001F]/.test(input.file.name)) throw new ClientError('invalid')
    if (limit > 0 && input.file.size > limit) throw new ClientError('large')
    return input
  }
  const value = input.value.trim()
  if (!value || /[\r\n]/.test(value)) throw new ClientError('invalid')
  if (input.type === 'path') {
    if (!/^(?:\/[^/]|[a-zA-Z]:[\\/])/.test(value)) throw new ClientError('invalid')
  } else {
    try {
      const url = new URL(value)
      if (!/^https?:\/\//.test(value) || url.username || url.password) throw new ClientError('invalid')
    } catch { throw new ClientError('invalid') }
  }
  return { type: input.type, value }
}
export interface ImportApi {
  types(): Promise<Importer[]>
  current(): Promise<ImportOperation | undefined>
  recent(): Promise<ImportOperation[]>
  prepare(key: string, input: ImportSource, limit: number): Promise<void>
  inspect(id: string): Promise<ImportSelection | undefined>
  start(id: string, input: ImportSelection): Promise<void>
  discard(id: string): Promise<void>
  pending(kind: PendingKind): Promise<number>
}
