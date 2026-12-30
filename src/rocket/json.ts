import { ClientError } from '../domain/errors'

export type Json = Record<string, unknown>
export const object = (value: unknown): Json => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {}
export const string = (value: unknown): string => typeof value === 'string' ? value : ''
export const number = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? value : 0
export const array = (value: unknown): unknown[] => Array.isArray(value) ? value : []
export const strings = (value: unknown) => array(value).map(string).filter(Boolean)
export function offsetHours(value: unknown): number | undefined {
  return typeof value === 'number' && value >= -12 && value <= 14 && Number.isInteger(value * 60) ? value : undefined
}

export function required(value: unknown): string {
  const result = string(value)
  if (!result) throw new ClientError('invalid')
  return result
}
export function rows(value: unknown) {
  if (!Array.isArray(value)) throw new ClientError('invalid')
  return value.map(object)
}

export function time(value: unknown): number {
  const raw = object(value).$date ?? value
  const ms = typeof raw === 'string' ? Date.parse(raw) : number(raw)
  return Number.isFinite(ms) && ms > 0 && ms < 8.64e15 ? ms : 0
}

export const languageCode = (code: string) => /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i.test(code)

export function translations(value: unknown) {
  const valid = Object.entries(object(value)).filter(([key, text]) => languageCode(key) && string(text).trim())
  if (valid.length) return Object.fromEntries(valid.map(([key, text]) => [key.toLowerCase(), string(text)]))
}
