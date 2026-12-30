import type { Room } from '../model'
import type { RoomInfo } from '../room-tools'
import type { RoomPatch } from '../room-settings'
import type { AdminPage } from './console'

export type RoomFilter = 'c' | 'p' | 'd' | 'teams' | 'discussions'
export type Listing = { automatic: boolean; favorite: boolean; featured: boolean }
export type RoomRecord = {
  id: string
  title: string
  type: RoomFilter | 'other'
  members: number
  messages: number
  archived: boolean
  creator: string
}
export type RoomDetail = RoomRecord & {
  room?: Room
  info: RoomInfo
  listing: Listing
}
export type Invitation = { id: string; room: string; created: number; expires: number; used: number; limit: number }
export interface AdminRooms {
  list(query: string, type: RoomFilter | 'all', offset: number): Promise<AdminPage<RoomRecord>>
  detail(id: string): Promise<RoomDetail>
  save(room: Room, patch: RoomPatch, listing?: Listing): Promise<void>
  act(room: Room, operation: 'archive' | 'unarchive' | 'delete'): Promise<void>
  invitations(): Promise<Invitation[]>
  revoke(id: string): Promise<void>
}
