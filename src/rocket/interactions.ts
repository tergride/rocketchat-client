import type { CardAction, CardApi, CardSource, Recipient } from '../domain/cards'
import { ClientError } from '../domain/errors'
import { newId } from '../domain/history'
import type { Transport } from './transport'

export class CardActions implements CardApi {
  constructor(private readonly api: Pick<Transport, 'mention'>) {}

  async act(message: CardSource, action: CardAction, users: Recipient[]) {
    if (!message.private || !message.rid || !message.id || action.app !== 'mention-core' || action.url ||
        !action.block || !['add-users', 'share-message', 'dismiss'].includes(action.id) ||
        !users.length || users.some(user => !action.recipients?.includes(user))) throw new ClientError('invalid')
    await this.api.mention({
      type: 'blockAction', triggerId: newId(), actionId: action.id, rid: message.rid, mid: message.id,
      ...(message.thread ? { tmid: message.thread } : {}),
      container: { type: 'message', id: message.id },
      payload: { blockId: action.block, value: JSON.stringify(users.map(user => ({ _id: user.id, username: user.username }))) },
    })
  }
}
