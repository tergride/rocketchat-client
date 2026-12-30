import { ClientError } from '../domain/errors'
import type { MessageReader, MessageTools } from '../domain/message-tools'
import { languageCode } from './json'
import { decodeMessage, decodeUser, object, required, rows, string, time } from './decode'
import type { Transport } from './transport'

export class MessageToolsApi implements MessageTools {
  constructor(private readonly api: Transport, private readonly userId: string) {}

  async report(messageId: string, description: string) {
    await this.api.post('chat.reportMessage', { messageId, description: description.trim() })
  }

  async receipts(rid: string, messageId: string) {
    const result = await this.api.get('chat.getMessageReadReceipts', { messageId })
    const readers = new Map<string, MessageReader>()
    for (const row of rows(result.receipts)) {
      if (row.roomId !== rid || row.messageId !== messageId) continue
      const id = string(row.userId)
      const at = time(row.ts)
      if (!id || !at || row.user != null && object(row.user)._id !== id) continue
      const previous = readers.get(id)
      if (!previous || previous.time < at) readers.set(id, { id, user: row.user ? decodeUser(row.user) : undefined, time: at })
    }
    return [...readers.values()].sort((a, b) => b.time - a.time)
  }

  async languages(targetLanguage: string) {
    const result = await this.api.get('autotranslate.getSupportedLanguages', { targetLanguage })
    return rows(result.languages).filter(row => languageCode(string(row.language)))
      .map(row => ({ value: required(row.language), label: string(row.name) || required(row.language) }))
  }

  async autoTranslate(roomId: string, enabled: boolean, target: string) {
    if (!languageCode(target)) throw new ClientError('invalid')
    if (enabled) {
      await this.api.post('autotranslate.saveSettings', { roomId, field: 'autoTranslateLanguage', value: target })
    }
    await this.api.post('autotranslate.saveSettings', { roomId, field: 'autoTranslate', value: enabled, defaultLanguage: target })
  }

  async translate(rid: string, messageId: string, targetLanguage: string) {
    if (!languageCode(targetLanguage)) throw new ClientError('invalid')
    const result = await this.api.post('autotranslate.translateMessage', { messageId, targetLanguage })
    const message = decodeMessage(result.message, this.userId)
    if (message.id !== messageId || message.rid !== rid || message.encrypted || message.eventType === 'rm') throw new ClientError('invalid')
    return message
  }
}
