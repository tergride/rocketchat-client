import { ClientError } from '../../domain/errors'
import type { Department, StaffApi, StaffMember, StaffRole } from '../../domain/support/staff'
import { number, object, required, string, strings, type Json } from '../json'
import { page, pageSize, segment } from '../results'
import type { Transport } from '../transport'

function decodeDepartment(row: Json): Department {
  return {
    id: required(row._id), name: required(row.name), description: string(row.description), email: string(row.email),
    count: number(row.numAgents), enabled: row.enabled === true,
    showOnRegistration: row.showOnRegistration === true, showOnOfflineForm: row.showOnOfflineForm === true,
    allowReceiveForwardOffline: row.allowReceiveForwardOffline === true, requestTagBeforeClosingChat: row.requestTagBeforeClosingChat === true,
    chatClosingTags: strings(row.chatClosingTags), fallbackForwardDepartment: string(row.fallbackForwardDepartment),
    departmentsAllowedToForward: strings(row.departmentsAllowedToForward),
    offlineMessageChannelName: string(row.offlineMessageChannelName), waitingQueueMessage: string(row.waitingQueueMessage),
    abandonedRoomsCloseCustomMessage: string(row.abandonedRoomsCloseCustomMessage),
  }
}

function member(row: Json): StaffMember {
  const username = required(row.username)
  return {
    id: required(row.agentId ?? row._id), username, name: string(row.name) || username, available: row.statusLivechat === 'available',
  }
}

const route = (id: string) => 'livechat/department/' + segment(id)
const search = (text: string, offset: number) => ({ text: text.trim() || undefined, offset, count: pageSize })

export class Staff implements StaffApi {
  constructor(private readonly api: Transport) {}

  async members(kind: StaffRole, text: string, offset: number) {
    return page(await this.api.get('livechat/users/' + kind, search(text, offset)), 'users', member)
  }

  async add(kind: StaffRole, username: string) {
    await this.api.post('livechat/users/' + kind, { username: required(username.trim()) })
  }

  async remove(kind: StaffRole, id: string) {
    await this.api.remove('livechat/users/' + kind + '/' + segment(id))
  }

  async availability(agentId: string, available: boolean) {
    const status = available ? 'available' : 'not-available'
    if ((await this.api.post('livechat/agent.status', { agentId, status })).status !== status) throw new ClientError('denied')
  }

  async departments(archived: boolean, text: string, offset: number) {
    const result = await this.api.get(archived ? 'livechat/departments/archived' : 'livechat/department', search(text, offset))
    return page(result, 'departments', decodeDepartment)
  }

  async choices(text: string, offset: number, exclude?: string, mine = false) {
    return page(await this.api.get('livechat/department', {
      ...search(text, offset), showArchived: 'true', excludeDepartmentId: exclude || undefined, onlyMyDepartments: mine ? 'true' : undefined,
    }), 'departments', decodeDepartment)
  }

  async department(id: string) {
    const data = decodeDepartment(object((await this.api.get(route(id))).department))
    if (data.id !== id) throw new ClientError('invalid')
    return data
  }

  async canCreate() {
    return (await this.api.get('livechat/department/isDepartmentCreationAvailable')).isDepartmentCreationAvailable === true
  }

  async save(item: Department) {
    if (item.requestTagBeforeClosingChat && !item.chatClosingTags.length ||
      item.id && item.fallbackForwardDepartment === item.id) throw new ClientError('invalid')
    const department = {
      name: required(item.name.trim()), email: required(item.email.trim()), description: item.description,
      enabled: item.enabled, showOnRegistration: item.showOnRegistration, showOnOfflineForm: item.showOnOfflineForm,
      requestTagBeforeClosingChat: item.requestTagBeforeClosingChat, chatClosingTags: item.chatClosingTags,
      fallbackForwardDepartment: item.fallbackForwardDepartment, allowReceiveForwardOffline: item.allowReceiveForwardOffline,
      departmentsAllowedToForward: item.departmentsAllowedToForward, offlineMessageChannelName: item.offlineMessageChannelName,
      waitingQueueMessage: item.waitingQueueMessage, abandonedRoomsCloseCustomMessage: item.abandonedRoomsCloseCustomMessage,
    }
    const body = { department }
    if (item.id) await this.api.update(route(item.id), body)
    else await this.api.post('livechat/department', body)
  }

  async archive(id: string, archive: boolean) {
    await this.api.post(route(id) + (archive ? '/archive' : '/unarchive'))
  }
  async delete(id: string) { await this.api.remove(route(id)) }

  async assignments(id: string, offset: number) {
    return page(await this.api.get(route(id) + '/agents', { offset, count: pageSize }), 'agents', member)
  }
  async assign(id: string, user: StaffMember, add: boolean) {
    const changes = [{ agentId: user.id, username: user.username }]
    await this.api.post(route(id) + '/agents', { upsert: add ? changes : [], remove: add ? [] : changes })
  }
}
