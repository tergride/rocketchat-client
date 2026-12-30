import { presence } from '../decode'
import type { DataSet, LoadFilter, Metric, ReportFilter, ReportsApi } from '../../domain/support/reports'
import { array, number, object, rows, string, type Json } from '../json'
import { page, pageSize } from '../results'
import type { Transport } from '../transport'

const route = 'livechat/analytics/dashboards/'
const aggregate = {
  conversations: 'conversation', productivity: 'productivity', agents: 'agents-productivity', abandoned: 'chats',
}
const clock = (seconds: number) => [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60]
  .map(value => value.toString().padStart(2, '0')).join(':')

function metric(label: string, input: unknown, seconds = false): Metric {
  const amount = typeof input === 'number' && Number.isFinite(input) ? input : undefined
  return { label, amount, value: amount == null ? string(input) || '—' : seconds ? clock(amount) : String(amount) }
}

function breakdown(data: Json, key: 'open' | 'closed' | 'onhold') {
  return Object.entries(data).flatMap(([name, row]) => typeof object(row)[key] === 'number' ? [metric(name, object(row)[key])] : [])
}

export class Reports implements ReportsApi {
  constructor(private readonly api: Transport) {}
  async query({ report, start, end, departmentId, chart }: ReportFilter): Promise<DataSet> {
    const params = { start, end, departmentId }
    if (report === 'trends') {
      const [chartData, agents] = await Promise.all([
        this.api.get(route + 'charts-data', { ...params, chartName: chart }),
        this.api.get('livechat/analytics/agent-overview', { from: start, to: end, departmentId, name: chart }),
      ])
      const labels = array(chartData.dataLabels)
      const seconds = chart !== 'Total_messages' && chart !== 'Total_conversations'
      return {
        list: array(chartData.dataPoints).map((value, i) => metric(string(labels[i]) || String(i + 1), value, seconds)),
        agents: rows(agents.data).map(row => metric(string(row.name), row.value, seconds)),
      }
    }
    if (report === 'status') {
      const data = await this.api.get(route + 'charts/agents-status', { departmentId })
      return { list: ['available', 'away', 'busy', 'offline'].map(key => metric(key, data[key])) }
    }
    if (report === 'summary') {
      const data = await this.api.get(route + 'charts/chats', params)
      return { list: ['open', 'closed', 'queued', 'onhold'].map(key => metric(key, data[key])) }
    }
    if (report === 'timings') {
      const data = await this.api.get(route + 'charts/timings', params)
      return { list: ['response', 'reaction', 'chatDuration'].flatMap(key => [
        metric(key, object(data[key]).avg, true), metric(key + 'Max', object(data[key]).longest, true),
      ]) }
    }
    if (report === 'byAgent' || report === 'byDepartment') {
      const data = await this.api.get(route + 'charts/chats-per-' + (report === 'byAgent' ? 'agent' : 'department'), params)
      const held = report === 'byAgent' ? breakdown(data, 'onhold') : []
      return { list: breakdown(data, 'open'), agents: breakdown(data, 'closed'), held: held.length ? held : undefined }
    }
    const data = await this.api.get(route + aggregate[report] + '-totalizers', params)
    return { list: rows(data.totalizers).map(row => metric(string(row.title), row.value)) }
  }
  async workload({ departmentId, agentId, includeOffline, order, descending }: LoadFilter, offset: number) {
    const columns = { agent: 'user.username', department: 'department.name', count: 'chats', status: 'user.status' }
    const sort = JSON.stringify({ [columns[order]]: descending ? -1 : 1, 'user._id': 1, 'department._id': 1 })
    const data = await this.api.get('livechat/queue', {
      offset, count: pageSize, includeOfflineAgents: includeOffline ? 'true' : undefined, departmentId, agentId, sort,
    })
    return page(data, 'queue', row => ({
      name: string(object(row.department).name), agent: string(object(row.user).username), status: presence(object(row.user).status), count: number(row.chats),
    }))
  }
}
