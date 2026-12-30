import type { Results } from '../results'

export type StaffRole = 'agent' | 'manager'

export interface StaffMember {
  id: string
  name: string
  username: string
  available: boolean
}

export interface Department {
  id: string
  name: string
  enabled: boolean
  description: string
  email: string
  count: number
  showOnRegistration: boolean
  showOnOfflineForm: boolean
  allowReceiveForwardOffline: boolean
  requestTagBeforeClosingChat: boolean
  chatClosingTags: string[]
  fallbackForwardDepartment: string
  departmentsAllowedToForward: string[]
  offlineMessageChannelName: string
  abandonedRoomsCloseCustomMessage: string
  waitingQueueMessage: string
}

export interface StaffApi {
  members(kind: StaffRole, text: string, offset: number): Promise<Results<StaffMember>>
  add(kind: StaffRole, username: string): Promise<void>
  remove(kind: StaffRole, id: string): Promise<void>
  availability(id: string, available: boolean): Promise<void>
  departments(archived: boolean, text: string, offset: number): Promise<Results<Department>>
  choices(text: string, offset: number, exclude?: string, mine?: boolean): Promise<Results<Department>>
  department(id: string): Promise<Department>
  canCreate(): Promise<boolean>
  save(item: Department): Promise<void>
  archive(id: string, archive: boolean): Promise<void>
  delete(id: string): Promise<void>
  assignments(id: string, offset: number): Promise<Results<StaffMember>>
  assign(id: string, member: StaffMember, add: boolean): Promise<void>
}

export const splitList = (raw: string) => [...new Set(raw.split(',').map(value => value.trim()).filter(Boolean))]

export function newDepartment(): Department {
  return {
    id: '', name: '', description: '', email: '', enabled: true, count: 0,
    showOnRegistration: true, showOnOfflineForm: true, allowReceiveForwardOffline: false,
    requestTagBeforeClosingChat: false, chatClosingTags: [], fallbackForwardDepartment: '',
    departmentsAllowedToForward: [], offlineMessageChannelName: '', abandonedRoomsCloseCustomMessage: '', waitingQueueMessage: '',
  }
}
