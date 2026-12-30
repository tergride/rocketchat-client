import type { MessageCard } from './cards'

export type Announcement = {
  id: string
  priority: number
  title: string
  text: string
  localized?: Record<string, { title: string; text: string }>
  link?: string
  version?: string
  warning?: boolean
  interactive?: boolean
  expires?: number
}

export interface AnnouncementApi {
  personal: Announcement[]
  list(mobile: boolean): Promise<Announcement[]>
  open(item: Announcement, language: string): MessageCard[]
  dismiss(item: Announcement): Promise<void>
}
