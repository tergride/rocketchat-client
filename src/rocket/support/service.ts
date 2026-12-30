import { ClientError } from '../../domain/errors'
import type { CleanupScope, Conversation, ConversationFilter, FinishRequest, Routing, SupportApi, Visitor } from '../../domain/support/service'
import { Contacts, fieldValues } from './contacts'
import { Operations } from './operations'
import { Reports } from './reports'
import { Widget } from './widget'
import { Staff } from './staff'
import type { Transport } from '../transport'
import { array, number, object, required, string, strings, time, type Json } from '../json'
import { decodeMessages } from '../decode'
import { page, pageSize, segment } from '../results'

const name = (row: Json) => string(row.name) || string(row.username)
const limit = (offset: number) => ({ offset, count: pageSize })

export function conversation(row: Json, queued = false): Conversation {
  if (!queued && row.t !== 'l') throw new ClientError('invalid')
  const visitor = object(row.v)
  const agent = object(row.servedBy)
  const last = object(row.lastMessage)
  const rid = required(queued ? row.rid : row._id)
  const transcript = object(row.transcriptRequest)
  return {
    rid, inquiry: queued ? required(row._id) : undefined,
    title: string(row.fname) || string(row.name) || name(visitor) || rid,
    visitor: string(visitor._id), contact: string(row.contactId), agent: string(agent._id), agentName: name(agent),
    time: time(row.closedAt) || time(row.lm) || time(row.ts), topic: string(row.topic), tags: strings(row.tags),
    fields: fieldValues(row.livechatData), source: string(object(row.source).type),
    department: string(row.departmentId) || string(row.department),
    waiting: row.waitingResponse === true, held: row.onHold === true, open: queued || row.open === true,
    preview: !last.t && last.rid === rid ? string(last.msg).slice(0, 180) : '',
    transcript: row.transcriptRequest ? { email: string(transcript.email), subject: string(transcript.subject) } : undefined,
  }
}

export function removalFilter(scope: CleanupScope): Json {
  if (scope.kind === 'all') return {}
  // Rocket.Chat treats an empty department list as every department.
  if (!scope.ids.length || scope.ids.some(id => !id.trim())) throw new ClientError('invalid')
  return { departmentIds: [...new Set(scope.ids)] }
}

export class Support implements SupportApi {
  readonly contacts: Contacts
  readonly operations: Operations
  readonly reports: Reports
  readonly widget: Widget
  readonly staff: Staff
  constructor(private readonly api: Transport, private readonly userId: string) {
    this.contacts = new Contacts(api)
    this.operations = new Operations(api)
    this.reports = new Reports(api)
    this.widget = new Widget(api)
    this.staff = new Staff(api)
  }

  async channels() {
    const { config } = await this.api.get('livechat/config/routing')
    if (object(config).autoAssignAgent === true) return []
    const { departments } = await this.api.get('livechat/agents/' + segment(this.userId) + '/departments', { enabledDepartmentsOnly: true })
    const ids = array(departments).map(row => string(object(row).departmentId)).filter(id => id && !id.includes('/'))
    return ['public', 'agent/' + this.userId, ...new Set(ids.map(id => 'department/' + id))]
  }

  async pending() {
    const data = await this.api.get('livechat/inquiries.queuedForUser', { count: 1 })
    return Math.max(0, number(data.total))
  }

  async list(filter: ConversationFilter, offset: number) {
    const { scope, closed, query, department } = filter
    if (scope === 'queue') {
      const data = await this.api.get(filter.supervise ? 'livechat/inquiries.list' : 'livechat/inquiries.queuedForUser', {
        ...limit(offset), department: department || undefined, sort: JSON.stringify({ ts: 1, _updatedAt: -1 }),
      })
      return page(data, 'inquiries', row => conversation(row, true))
    }
    const data = await this.api.get('livechat/rooms', {
      ...limit(offset), agents: scope === 'mine' ? [this.userId] : filter.agents, roomName: query.trim() || undefined,
      createdAt: JSON.stringify(filter.createdAt), closedAt: closed ? JSON.stringify(filter.closedAt) : undefined,
      customFields: JSON.stringify(filter.customFields),
      departmentId: department || undefined, open: !closed, sort: JSON.stringify(closed ? { closedAt: -1 } : { lm: -1 }),
    })
    return page(data, 'rooms', row => conversation(row))
  }

  async details(roomId: string) {
    const result = conversation(object((await this.api.get('rooms.info', { roomId })).room))
    if (result.rid !== roomId) throw new ClientError('invalid')
    return result
  }

  async visitor(visitorId: string) {
    const row = object((await this.api.get('livechat/visitors.info', { visitorId })).visitor)
    if (!visitorId || row._id !== visitorId) throw new ClientError('invalid')
    return {
      multipleEmails: array(row.visitorEmails).length > 1, multiplePhones: array(row.phone).length > 1,
      id: visitorId, name: string(row.name), fields: fieldValues(row.livechatData),
      email: string(object(array(row.visitorEmails)[0]).address), phone: string(object(array(row.phone)[0]).phoneNumber),
    }
  }

  async history(rid: string, search: string, offset: number) {
    const data = await this.api.get('livechat/' + segment(rid) + '/messages', {
      ...limit(offset), searchTerm: search.trim() || undefined, sort: JSON.stringify({ ts: -1 }),
    })
    return { items: decodeMessages(data.messages, this.userId, rid), total: number(data.total) }
  }

  async transfers(rid: string, offset: number) {
    const data = await this.api.get('livechat/transfer.history/' + segment(rid), limit(offset))
    return page(data, 'history', row => ({
      time: time(row.ts), from: name(object(row.transferredBy)), to: name(object(row.transferredTo)) || name(object(row.department)),
      queued: row.scope === 'queue', comment: string(row.comment),
    }))
  }

  async availability(enabled?: boolean) {
    if (enabled === undefined) return (await this.api.get('me')).statusLivechat === 'available'
    const status = enabled ? 'available' : 'not-available'
    const result = await this.api.post('livechat/agent.status', { status })
    if (result.status !== status) throw new ClientError('denied')
    return enabled
  }

  async take(inquiryId: string, recipient?: string) {
    await this.api.post('livechat/inquiries.take', { inquiryId: required(inquiryId), userId: recipient === undefined ? undefined : required(recipient) })
  }
  async removeClosed(roomId: string) {
    await this.api.post('livechat/rooms.delete', { roomId: required(roomId) })
  }
  async clearClosed(scope: CleanupScope) {
    const result = await this.api.post('livechat/rooms.removeAllClosedRooms', removalFilter(scope))
    if (typeof result.removedRooms !== 'number' || !Number.isSafeInteger(result.removedRooms) || result.removedRooms < 0) throw new ClientError('invalid')
    return result.removedRooms
  }
  async join(roomId: string) { await this.api.get('livechat/room.join', { roomId }) }

  async edit(room: Conversation, visitor: Visitor, original: Visitor) {
    if (room.visitor !== visitor.id || original.id !== visitor.id || !room.open) throw new ClientError('invalid')
    const email = visitor.email.trim() !== original.email.trim()
    const phone = visitor.phone.trim() !== original.phone.trim()
    if (email || phone) {
      const current = await this.visitor(visitor.id)
      if ((email && (current.multipleEmails || current.email !== original.email)) ||
          (phone && (current.multiplePhones || current.phone !== original.phone))) throw new ClientError('conflict')
    }
    const fields = Object.fromEntries(Object.entries(fieldValues(visitor.fields)).filter(([key, value]) => original.fields[key] !== value))
    await this.api.post('livechat/room.saveInfo', {
      roomData: { _id: room.rid, topic: room.topic, tags: room.tags, livechatData: fieldValues(room.fields) },
      guestData: {
        _id: visitor.id, name: visitor.name === original.name ? undefined : visitor.name,
        // saveGuest ignores empty strings. The model unsets a contact when it trims to empty.
        email: email ? visitor.email.trim() || ' ' : undefined, phone: phone ? visitor.phone.trim() || ' ' : undefined,
        livechatData: Object.keys(fields).length ? fields : undefined,
      },
    })
  }

  async destinations(department: boolean, query: string, offset: number, onlyAvailable = false) {
    const data = await this.api.get(department ? 'livechat/department' : 'livechat/users/agent', {
      ...limit(offset), text: query.trim() || undefined, enabled: department ? true : undefined,
      onlyAvailable: !department && onlyAvailable ? true : undefined,
    })
    return page(data, department ? 'departments' : 'users', row => ({
      id: required(row._id), name: name(row), username: string(row.username), available: row.statusLivechat === 'available',
    }))
  }

  async transfer(roomId: string, target: Routing, comment: string) {
    await this.api.post('livechat/room.forward', { roomId, ...target, comment: comment || undefined })
  }

  async requeue(roomId: string) {
    if (!(await this.api.post('livechat/inquiries.returnAsInquiry', { roomId })).result) throw new ClientError('conflict')
  }

  async transcript(rid: string, request?: { email: string; subject: string }) {
    const route = 'livechat/transcript/' + segment(rid)
    if (request) await this.api.post(route, request)
    else await this.api.remove(route)
  }

  async close(rid: string, request: FinishRequest) {
    const { comment, tags, transcript } = request
    await this.api.post('livechat/room.closeByUser', {
      rid, comment: comment || undefined, tags,
      transcriptEmail: transcript === false ? { sendToVisitor: false }
        : transcript ? { sendToVisitor: true, requestData: transcript } : undefined,
    })
  }
}
