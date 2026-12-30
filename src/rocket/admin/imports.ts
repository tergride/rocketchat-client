import { ClientError } from '../../domain/errors'
import { encode64 } from '../../domain/base64'
import { canDiscard, canPrepare, checkedSource, selectedRecords, type ImportApi, type ImportOperation, type ImportPhase, type ImportSelection,
  type ImportSource, type PendingKind } from '../../domain/admin/imports'
import { number, object, rows, required, string, strings, time, type Json } from '../json'
import type { Transport } from '../transport'

function phase(row: Json): ImportPhase {
  const status = string(row.status).replace(/^importer_/, '')
  if (status === 'done') return 'done'
  if (status === 'import_cancelled') return 'canceled'
  if (status === 'import_failed' || row.valid === false) return 'error'
  if (row.valid !== true) return 'unknown'
  if (status === 'new') return 'new'
  if (status === 'user_selection') return 'ready'
  if (/^(?:importing_|finishing$)/.test(status)) return 'importing'
  if (/^(?:uploading$|downloading_file$|file_loaded$|preparing_)/.test(status)) return 'loading'
  return 'unknown'
}

function operation(row: Json): ImportOperation {
  const count = object(row.count)
  return {
    id: required(row._id), name: string(row.type) || string(row.importerKey), key: required(row.importerKey),
    reviewable: row.valid === true && (row.status === 'importer_file_loaded' || row.status === 'importer_user_selection'),
    phase: phase(row), date: time(row.ts), total: number(count.total), completed: number(count.completed), errors: number(count.error),
    count: { users: number(count.users), channels: number(count.channels), contacts: number(count.contacts), messages: number(count.messages) },
  }
}
function selection(data: Json): ImportSelection {
  return {
    users: rows(data.users).map(row => ({
      id: required(row.user_id), label: string(row.username) || string(row.email) || required(row.user_id),
      detail: string(row.email), selected: row.do_import !== false,
    })),
    channels: rows(data.channels).map(row => ({
      id: required(row.channel_id), label: string(row.name) || required(row.channel_id), detail: '', selected: row.do_import !== false,
    })),
    contacts: rows(data.contacts ?? []).map(row => ({
      id: required(row.id), label: string(row.name) || required(row.id), detail: strings(row.emails).join(', '), selected: row.do_import !== false,
    })),
    messages: number(data.message_count),
  }
}

export class Imports implements ImportApi {
  constructor(private readonly api: Transport) {}

  async types() {
    return rows(await this.api.list('importers.list')).map(row => ({ key: required(row.key), name: required(row.name) }))
  }
  async current() {
    const data = await this.api.get('getCurrentImportOperation')
    return data.operation ? operation(object(data.operation)) : undefined
  }
  async recent() {
    return rows(await this.api.list('getLatestImportOperations')).map(operation)
  }

  private async idle() {
    if (!canPrepare(await this.current())) throw new ClientError('conflict', 'admin.importChanged')
  }
  async prepare(key: string, source: ImportSource, limit: number) {
    const input = checkedSource(source, limit)
    if (!key) throw new ClientError('invalid')
    if (input.type === 'upload') {
      const file = input.file
      const binaryContent = encode64(await file.arrayBuffer())
      await this.idle()
      await this.api.post('uploadImportFile', {
        binaryContent, importerKey: key, contentType: file.type || 'application/octet-stream', fileName: file.name,
      })
    } else {
      await this.idle()
      await this.api.post('downloadPublicImportFile', { fileUrl: input.value, importerKey: key })
    }
  }

  private async requireCurrent(id: string, ready = false) {
    // The upstream API always acts on the last import across the entire workspace.
    const current = await this.current()
    if (!current || current.id !== id || !current.reviewable || !(current.phase === 'ready' || (!ready && current.phase === 'loading'))) {
      throw new ClientError('conflict', 'admin.importChanged')
    }
    return current
  }
  async inspect(id: string) {
    await this.requireCurrent(id)
    const result = await this.api.get('getImportFileData')
    if (result.waiting === true) return
    await this.requireCurrent(id, true)
    return selection(result)
  }
  async start(id: string, data: ImportSelection) {
    const input = {
      users: selectedRecords(data.users), channels: selectedRecords(data.channels), contacts: selectedRecords(data.contacts),
    }
    await this.requireCurrent(id, true)
    await this.api.post('startImport', { input })
  }
  async discard(id: string) {
    const current = await this.current()
    if (!current || current.id !== id || !canDiscard(current)) throw new ClientError('conflict', 'admin.importChanged')
    await this.api.post('import.clear')
  }

  async pending(kind: PendingKind) {
    await this.idle()
    return number((await this.api.post(kind === 'avatars' ? 'downloadPendingAvatars' : 'downloadPendingFiles')).count)
  }
}
