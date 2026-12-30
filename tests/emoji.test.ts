import { expect, it } from 'vitest'
import { onlyEmoji, asEmoji, findEmoji, spans } from '../src/domain/markup'

it('renders Rocket.Chat keycaps, aliases, skin tones and joined emoji without changing unknown codes', () => {
  expect(asEmoji(':seven:')).toBe('7️⃣')
  expect(asEmoji(':six:')).toBe('6️⃣')
  expect(asEmoji(':thumbsup_tone2:')).toBe('👍🏼')
  expect(asEmoji(':thumbup:')).toBe('👍')
  expect(asEmoji(':unknown_company_code:')).toBe(':unknown_company_code:')
  expect(findEmoji('seven')[0]).toBe(':seven:')
  expect(asEmoji(':woman_technologist:')).toContain('‍')
})

it('preserves code and URLs while translating adjacent and formatted shortcuts', () => {
  const parts = spans(':seven::six: **:six:** `:six:` https://example.org/:six:', 'quote')
  expect(parts.map(part => part.value).join('')).toBe('7️⃣6️⃣ 6️⃣ :six: https://example.org/:six:')
})

it('enlarges up to three emoji clusters, including flags, keycaps and compound emoji', () => {
  for (const sample of ['👍🏽', '🇧🇾 👨‍👩‍👧‍👦 6️⃣', ':seven::six:', '🔥 :typingcat: ✨']) expect(onlyEmoji(sample)).toBe(true)
  for (const sample of ['', ' ', '6 7', '🔥 :six: :seven: 🔥', '🔥hello', '👩‍🚀🚀❤️🙂']) expect(onlyEmoji(sample)).toBe(false)
})
