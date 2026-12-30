export interface CalendarEntry {
  id: string
  title: string
  description: string
  start: number
  end?: number
  reminder: number
  link: string
  busy: boolean
  imported: boolean
}

export interface CalendarApi {
  list(day: number): Promise<CalendarEntry[]>
  get(id: string): Promise<CalendarEntry>
  save(entry: CalendarEntry): Promise<string>
  remove(entry: CalendarEntry): Promise<void>
}

export function localInput(time: number) {
  const date = new Date(time)
  return new Date(time - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

export const reminderLimit = 40320
