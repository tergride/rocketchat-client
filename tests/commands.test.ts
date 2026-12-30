import { expect, test } from 'vitest'
import { commandTarget, parseCommand, suggestionPrefix } from '../src/domain/commands'
import { spans } from '../src/domain/markup'

test('slash commands are distinct from literal sentences and preserve the whole argument', () => {
  expect(parseCommand('  /shrug One\nTwo  ')?.expanded).toBe('One\nTwo ¯\\\\_(ツ)_/¯')
  expect(parseCommand('/GIMME please')?.expanded).toBe('༼ つ ◕_◕ ༽つ please')
  expect(parseCommand(' /unknown text ')).toEqual({ name: 'unknown', params: 'text', expanded: undefined })
  expect(parseCommand('go to /help')).toBeUndefined()
  expect(parseCommand('/ text')).toBeUndefined()
})

test('the official shrug expansion keeps both arms and a single visible backslash', () => {
  const parts = spans(parseCommand('/shrug Ready')!.expanded!, 'quote')
  expect(parts.map(part => part.value).join('')).toBe('Ready ¯\\_(ツ)_/¯')
  expect(parts.every(part => part.type === 'text')).toBe(true)
})

test('suggestions do not trigger for URL fragments and mid-sentence commands', () => {
  expect(suggestionPrefix('+:rocket')).toEqual({ prefix: '+:', value: 'rocket' })
  expect(suggestionPrefix('до :+1')).toEqual({ prefix: ':', value: '+1' })
  expect(suggestionPrefix(' @here')).toEqual({ prefix: '@', value: 'here' })
  for (const value of ['go /me', 'https://example.test/#c', 'q@example', ':seven:']) expect(suggestionPrefix(value)).toBeUndefined()
})

test('open distinguishes direct chat logins from room names and does not infer a new DM from arbitrary text', () => {
  const rooms = [
    { type: 'p', id: 'group', name: 'team' },
    { type: 'd', id: 'direct', name: 'display', peer: 'team' },
    { type: 'l', id: 'visitor', name: 'guest' },
  ] as const
  expect(commandTarget('#TEAM', rooms)).toEqual({ rid: 'group' })
  expect(commandTarget('@team', rooms)).toEqual({ rid: 'direct' })
  expect(commandTarget('team', rooms)).toEqual({ rid: 'group' })
  expect(commandTarget('@контакт-2', rooms)).toEqual({ username: 'контакт-2' })
  for (const arg of ['', '#', '#guest', 'unknown', '@', '@here', '@ALL', '@two words', '@first\nsecond', '@https://host']) {
    expect(commandTarget(arg, rooms)).toBeUndefined()
  }
})
