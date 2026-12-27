import { describe, expect, it } from 'vitest'
import { sharedMentions } from '../src/domain/mentions'

const enabled = { enabled: true, files: true, defaultPrivate: false, forcePrivate: false, mentions: true }

describe('encrypted mention metadata', () => {
  it('only includes unique referenced handles and channels', () => {
    const targets = sharedMentions('Привет @анна.с, @alice-test! @alice-test\n> @remote@chat.example #чат #team. @here', enabled)
    expect(targets).toEqual({ users: ['@анна.с', '@alice-test', '@remote@chat.example', '@here'], channels: ['#чат', '#team'] })
  })

  it('does not disclose addresses, code, escaped characters, URLs or markdown link captions', () => {
    const draft = [
      'person@example.test \\@hidden \\#protected https://localhost/@name#fragment',
      '[body @mention #room](https://localhost) `sample @private #hidden`',
      '```ts\nconst a = "@x" // @internal\n```',
      '# @',
    ].join('\n')
    expect(sharedMentions(draft, enabled)).toBeUndefined()
  })

  it('keeps metadata private when permission is missing or disabled', () => {
    for (const policy of [undefined, { ...enabled, enabled: false }, { ...enabled, mentions: false }, { ...enabled, mentions: undefined }]) {
      expect(sharedMentions('Данные @name #room', policy)).toBeUndefined()
    }
  })
})
