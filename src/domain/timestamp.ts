export const timestampFormats = ['t', 'T', 'd', 'D', 'f', 'F', 'R'] as const
export type TimestampFormat = typeof timestampFormats[number]
export interface MessageTimestamp { time: number; format: TimestampFormat }

const timestamp = /^<t:(\d{10}|(?:\d{4}-\d{2}-\d{2}T)?\d{2}:\d{2}(?::\d{2}(?:\.\d{3})?)?(?:[+-]\d{2}:\d{2}|Z)?)(?::([tTdDfFR]))?>$/

export function parseTimestamp(token: string, today = new Date()): MessageTimestamp | undefined {
  const match = timestamp.exec(token)
  if (!match) return
  const source = match[1]!
  const format = (match[2] || 't') as TimestampFormat
  if (/^\d+$/.test(source)) return { time: Number(source) * 1000, format }
  const full = source.includes('T') ? source : today.toISOString().slice(0, 10) + 'T' + source
  const time = Date.parse(full)
  const day = Date.parse(full.slice(0, 10) + 'T00:00:00Z')
  if (!Number.isFinite(time) || !Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== full.slice(0, 10)) return
  return { time, format }
}

export function timestampCode(time: number, format: TimestampFormat) {
  const seconds = Math.floor(time / 1000)
  return seconds >= 0 && seconds <= 9999999999 ? '<t:' + String(seconds).padStart(10, '0') + ':' + format + '>' : ''
}
