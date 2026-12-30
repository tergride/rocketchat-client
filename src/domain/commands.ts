import type { Room } from './model'

const faces = new Map([
  ['shrug', '¯\\\\_(ツ)_/¯'], ['tableflip', '(╯°□°）╯︵ ┻━┻'], ['unflip', '┬─┬ ノ( ゜-゜ノ)'],
  ['lennyface', '( ͡° ͜ʖ ͡°)'], ['gimme', '༼ つ ◕_◕ ༽つ'],
])

export const localCommands = [...faces.keys(), 'help', 'open']
export const builtInCommands = [
  'me', 'status', 'topic', 'invite', 'join', 'create', 'hide', 'msg', 'mute', 'unmute', 'kick', 'ban', 'unban',
  'archive', 'unarchive', 'leave', 'part', 'invite-all-to', 'invite-all-from',
]

type SubscribedRoom = Pick<Room, 'id' | 'type' | 'name' | 'peer' | 'directMembers'>
export type OpenTarget = { rid: string } | { username: string }

export function commandTarget(params: string, rooms: readonly SubscribedRoom[]): OpenTarget | undefined {
  const selector = params[0]
  const target = params.replace(/^[@#]/, '')
  if (!target || /[\r\n]/.test(target)) return
  const candidates = rooms.filter(room => room.type === 'd' ? selector !== '#' :
    selector !== '@' && (room.type === 'c' || room.type === 'p'))
  const name = (room: SubscribedRoom) => room.type === 'd' && !room.directMembers?.length && room.peer || room.name
  const match = candidates.find(room => name(room) === target)
    ?? candidates.find(room => name(room).toLowerCase() === target.toLowerCase())
  if (match) return { rid: match.id }
  if (selector === '@' && /^[\p{L}\p{M}\p{N}_.+-]+$/u.test(target) && !/^(?:all|here)$/i.test(target)) {
    return { username: target }
  }
}

export function parseCommand(raw: string) {
  const match = /^\/(\S+)([\s\S]*)$/.exec(raw.trim())
  if (!match) return
  const name = match[1]!.toLowerCase()
  const params = match[2]!.trim()
  const face = faces.get(name)
  const expanded = face && (name === 'gimme' ? [face, params] : [params, face]).filter(Boolean).join(' ')
  return { name, params, expanded }
}

export function suggestionPrefix(input: string) {
  const match = /^\s*(\/|\+:)([\p{L}\p{N}_.+-]*)$/u.exec(input) ??
    /(?:^|[\s>])([@#:])([\p{L}\p{N}_.+-]*)$/u.exec(input)
  if (match) return { prefix: match[1]!, value: match[2]! }
}
