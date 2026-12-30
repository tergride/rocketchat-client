import { reminderLimit, type CalendarApi, type CalendarEntry } from '../domain/calendar'
import { ClientError } from '../domain/errors'
import { externalLink } from '../domain/urls'
import { number, object, required, rows, string, time, type Json } from './json'
import type { Transport } from './transport'

export class Calendar implements CalendarApi {
  constructor(private readonly api: Pick<Transport, 'get' | 'post'>, private readonly owner: string) {}

  private event(data: Json): CalendarEntry {
    const start = time(data.startTime)
    if (data.uid !== this.owner || !start) throw new ClientError('invalid')
    return {
      id: required(data._id), title: string(data.subject), description: string(data.description),
      start, end: time(data.endTime) || undefined, reminder: number(data.reminderMinutesBeforeStart),
      link: externalLink(string(data.meetingUrl)), busy: data.busy !== false, imported: data.source === 'outlook',
    }
  }

  async list(day: number) {
    if (!time(day)) throw new ClientError('invalid')
    const reply = await this.api.get('calendar-events.list', { date: new Date(day).toISOString() })
    return rows(reply.data).filter(row => row.uid === this.owner && time(row.startTime))
      .map(row => this.event(row)).sort((a, b) => a.start - b.start)
  }

  async get(id: string) {
    const reply = await this.api.get('calendar-events.info', { id })
    const event = this.event(object(reply.event))
    if (event.id !== id) throw new ClientError('invalid')
    return event
  }

  async save(entry: CalendarEntry) {
    if (entry.imported) throw new ClientError('denied')
    const { id, title, description, start, end, link, reminder, busy } = entry
    if (!title.trim() || title.length > 256 || description.length > 8192) throw new ClientError('invalid')
    if (!time(start) || end !== undefined && (!time(end) || end <= start)) throw new ClientError('invalid', 'integrations.calendarTime')
    if (!Number.isSafeInteger(reminder) || reminder < 0 || reminder > reminderLimit) throw new ClientError('invalid', 'integrations.reminderLimit')
    if (link && !externalLink(link)) throw new ClientError('invalid', 'integrations.linkHint')
    const reply = await this.api.post(id ? 'calendar-events.update' : 'calendar-events.create', {
      eventId: id || undefined, subject: title.trim(), description, meetingUrl: externalLink(link),
      startTime: new Date(start).toISOString(), endTime: end ? new Date(end).toISOString() : undefined,
      reminderMinutesBeforeStart: reminder, busy,
    })
    return id || required(reply.id)
  }

  async remove(entry: CalendarEntry) {
    if (!entry.id || entry.imported) throw new ClientError('denied')
    await this.api.post('calendar-events.delete', { eventId: entry.id })
  }

}
