import type { Presence } from '../model'
import type { Results } from '../results'

export const charts = [
  'Total_conversations', 'Avg_chat_duration', 'Total_messages', 'Avg_first_response_time', 'Best_first_response_time',
  'Avg_response_time', 'Avg_reaction_time',
] as const
export const reports = [
  'summary', 'status', 'timings', 'byAgent', 'byDepartment', 'conversations', 'productivity', 'agents', 'abandoned', 'trends',
] as const
export type Report = (typeof reports)[number]
export type Chart = (typeof charts)[number]
export type ReportFilter = { report: Report; chart: Chart; start: string; end: string; departmentId?: string }
export type Metric = { label: string; value: string; amount?: number }
export type DataSet = { list: Metric[]; agents?: Metric[]; held?: Metric[] }
export const loadOrder = ['agent', 'department', 'count', 'status'] as const
export type LoadOrder = (typeof loadOrder)[number]
export type LoadFilter = { departmentId?: string; agentId?: string; includeOffline: boolean; order: LoadOrder; descending: boolean }
export type Load = { name: string; agent: string; status?: Presence; count: number }
export interface ReportsApi {
  query(filters: ReportFilter): Promise<DataSet>
  workload(filter: LoadFilter, offset: number): Promise<Results<Load>>
}

export function reportDays() {
  const format = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  const day = new Date()
  const to = format(day)
  day.setDate(day.getDate() - 6)
  return { from: format(day), to }
}

export function period(from: string, to: string, report: Report = 'summary') {
  if (![from, to].every(day => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0, 10) === day)) return
  const start = new Date(from + 'T00:00:00')
  const end = new Date(to + 'T23:59:59.999')
  if (!Number.isFinite(start.valueOf()) || !Number.isFinite(end.valueOf()) || start > end) return
  // Rocket.Chat interprets trend labels as calendar days in the account's timezone.
  if (report === 'trends') return { start: from, end: to }
  return { start: start.toISOString(), end: end.toISOString() }
}
