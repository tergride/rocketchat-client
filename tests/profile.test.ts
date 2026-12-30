import { expect, it, vi } from 'vitest'
import { offsetLabel } from '../src/ui/shared/format'
import { profileChanges } from '../src/domain/profile'
import { decodeProfile, OwnProfileApi } from '../src/rocket/profile'
import { Transport } from '../src/rocket/transport'

const me = { _id: 'uid', username: 'test', name: 'Test', services: { password: { exists: true } } }
const client = () => new OwnProfileApi(new Transport('http://127.0.0.1:3200'), me._id)

it('displays fractional offsets and rejects invalid values without changing the user profile', async () => {
  expect(offsetLabel(5.75)).toBe('UTC+05:45')
  expect(offsetLabel(-3.5)).toBe('UTC-03:30')
  expect(offsetLabel(-0)).toBe('UTC+00:00')
  expect(decodeProfile({ ...me, utcOffset: 5.75 }, []).utcOffset).toBe(5.75)
  expect(decodeProfile({ ...me, utcOffset: 15 }, []).utcOffset).toBeUndefined()
  await expect(client().saveOffset(Number.NaN)).rejects.toMatchObject({ reason: 'invalid' })
})

it('keeps disabled fields out of updates and preserves required custom fields', () => {
  const profile = decodeProfile({ ...me, customFields: { team: 'A', office: '1' } }, [
    { _id: 'Accounts_AllowUsernameChange', value: false },
    { _id: 'Accounts_AllowEmailChange', value: false },
    { _id: 'Accounts_CustomFields', value: JSON.stringify({
      team: { type: 'select', options: ['A', 'B'], readOnly: true },
      office: { type: 'text', required: true, minLength: 1, maxLength: 5 },
    }) },
  ])
  const draft = structuredClone(profile)
  Object.assign(draft.details, { username: 'other', email: 'new@example.invalid', bio: '  Bio ' })
  draft.custom[0]!.value = 'B'
  draft.custom[1]!.value = '2'
  expect(profileChanges(profile, draft)).toEqual({ data: { bio: 'Bio' }, customFields: { team: 'A', office: '2' } })
  expect(decodeProfile(me, [{ _id: 'Accounts_CustomFields', value: '{' }]).custom).toEqual([])
})

it('respects disabled profiles and presence, and requires a local password or OAuth permission', () => {
  const locked = decodeProfile({ ...me, presenceDisabledByAdmin: true }, [
    { _id: 'Accounts_AllowUserProfileChange', value: false },
    { _id: 'Accounts_StatusVisibility_Admin_Enabled', value: true },
    { _id: 'Accounts_StatusVisibility_Enabled', value: true },
  ])
  expect(Object.values(locked.can).every(value => !value)).toBe(true)
  expect(decodeProfile({ ...me, services: {} }, []).can.password).toBe(false)
  const expiry = Date.now() + 3600000
  const allowed = decodeProfile({ ...me, services: { totp: { enabled: true } }, statusExpiresAt: new Date(expiry).toISOString() }, [
    { _id: 'Accounts_AllowPasswordChangeForOAuthUsers', value: true }, { _id: 'Accounts_AllowInvisibleStatusOption', value: false },
  ])
  expect(allowed).toMatchObject({ factor: 'totp', expiresAt: expiry, can: { password: true, invisible: false } })
})

it('validates self-service profile requests, avatar links and identity challenges', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ result: false }))
    .mockResolvedValueOnce(Response.json({ error: 'totp-required', details: { method: 'email' } }, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ user: { ...me, _id: 'other' } }))
  const api = client()
  for (const url of ['invalid', 'http://example.invalid/a', 'https://test@example.invalid/']) {
    await expect(api.avatar(url)).rejects.toMatchObject({ key: 'accounts.avatarUrlError' })
  }
  expect(fetch).not.toHaveBeenCalled()
  await expect(api.update({ data: { username: 'taken' } })).rejects.toMatchObject({ reason: 'conflict' })
  await expect(api.update({ data: { email: 'test@example.invalid' } })).rejects.toMatchObject({ reason: '2fa', factor: 'email' })
  await expect(api.update({ data: { name: 'Change' } })).rejects.toMatchObject({ reason: 'invalid' })
  expect(fetch).toHaveBeenCalledTimes(3)
})

it('accepts only image data from avatar suggestions and sends the selected service as multipart', async () => {
  const avatar = { service: 'gitlab', contentType: 'image/png', blob: 'data:image/png;base64,AAAA' }
  const fetch = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ suggestions: { avatar, unsafe: { ...avatar, blob: 'https://example.invalid/' } } }))
    .mockResolvedValueOnce(Response.json({ success: true }))
  const api = client()
  const suggestions = await api.suggestions()
  expect(suggestions).toEqual([avatar])
  await api.avatar(suggestions[0]!)
  const body = fetch.mock.calls[1]![1]?.body as FormData
  expect(body.get('service')).toBe('gitlab')
  expect(await (body.get('image') as File).text()).toBe(avatar.blob)
})
