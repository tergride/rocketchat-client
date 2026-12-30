import type { Room } from '../domain/model'
import { object, string, type Json } from './json'

function origin(value: unknown) {
  const name = string(value).trim()
  return /^(?:[\w.-]+|\[[a-f\d:]+\])(?::\d{1,5})?$/i.test(name) && name.length <= 255 ? name : undefined
}

export function federationInfo(room: Json): Room['federation'] {
  if (room.federated === true) {
    const native = !!room.federation && typeof room.federation === 'object' && !Array.isArray(room.federation)
    const details = object(room.federation)
    const from = (ref: string) => ref.includes(':') ? origin(ref.slice(ref.indexOf(':') + 1)) : undefined
    return {
      protocol: 'Matrix',
      origin: from(string(room.name)) ?? origin(details.origin) ?? from(string(details.mrid)),
      blocked: native ? 'unavailable' : 'legacy',
    }
  }
  // XMPP rooms are local Rocket.Chat rooms and do not require a Matrix license.
  const xmpp = object(room.xmppFederation)
  if (xmpp.version !== 1 || !['dm', 'host-muc', 'remote-muc'].includes(string(xmpp.role))) return
  const address = string(xmpp.role === 'dm' ? xmpp.with : xmpp.muc)
  return { protocol: 'XMPP', origin: origin(xmpp.origin) ?? origin(address.split('@')[1]) }
}
