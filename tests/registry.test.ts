import { expect, test, vi } from 'vitest'
import { accountDefaults, defaults } from '../src/domain/settings'
import { preferences } from '../src/storage/preferences'
import { AccountRegistry, type Profile } from '../src/storage/registry'
import { accountKey } from '../src/storage/secure'
import { server, user } from './fixtures'

test('invalid preferences revert independently, including per-network limits', () => {
  const base = defaults(false)
  for (const bad of [null, [], 0, 'system']) expect(preferences(bad, base)).toEqual(base)
  const loaded = preferences({ theme: 'blue', motion: 'invalid', dense: true, mediaDays: -1, loading: { wifi: { video: 12, image: -2 } } }, base)
  expect(preferences({ motion: 'reduce' }, base).motion).toBe('reduce')
  expect(loaded).toEqual({ ...base, dense: true, loading: { ...base.loading, wifi: { ...base.loading.wifi, video: 12 } } })
})

async function registry() {
  const key = await accountKey(server.url, user.id)
  const profile: Profile = {
    identity: { key, server, user, preference: 'default' },
    room: 'general', status: 'active', settings: accountDefaults(),
  }
  const data = new Map<string, string>()
  const storage: Storage = {
    getItem: name => data.get(name) ?? null, setItem: (name, value) => { data.set(name, value) },
    removeItem: name => { data.delete(name) }, key: () => null, clear: () => data.clear(), get length() { return data.size },
  }
  let raw = JSON.stringify({ accounts: [profile], selected: key })
  const db = {
    registry: vi.fn(async () => raw),
    saveRegistry: vi.fn(async (value: string) => { raw = value }),
  }
  const notice = vi.fn()
  return { profile, db, notice, storage, start: () => new AccountRegistry(db, notice, () => storage) }
}

test('reopens profiles with obsolete provider and calling settings and keeps the selected room', async () => {
  const { profile, db, start, notice } = await registry()
  const legacy = {
    ...profile,
    identity: { ...profile.identity, server: { ...server, ldap: true, videoConference: true } },
    settings: { ...profile.settings, voipRingerVolume: 45, notifications: false },
  }
  db.registry.mockResolvedValueOnce(JSON.stringify({ version: 2, revision: 3, selected: profile.identity.key, accounts: [legacy] }))
  const current = start()
  const saved = await current.load()
  expect(saved.accounts).toEqual([{ ...profile, settings: { ...profile.settings, notifications: false } }])
  await current.save(saved.selected, saved.accounts)
  expect(await start().load()).toMatchObject({ selected: profile.identity.key, accounts: saved.accounts, revision: 4 })
  expect(notice).not.toHaveBeenCalled()
})

test('a newer fallback wins over an older IndexedDB snapshot until a successful write', async () => {
  const { db, start, storage } = await registry()
  const first = start()
  const saved = await first.load()
  db.saveRegistry.mockRejectedValueOnce(new Error('disk full'))
  await first.save(saved.selected, [{ ...saved.accounts[0]!, room: 'new' }])
  expect(storage.length).toBe(1)
  const restart = start()
  const next = await restart.load()
  expect(next.accounts[0]?.room).toBe('new')
  await restart.save(next.selected, next.accounts)
  expect(storage.length).toBe(0)
  expect((await start().load()).accounts[0]?.room).toBe('new')
})

test('unreadable and partial registries survive automatic saves', async () => {
  const { profile, db, start, notice } = await registry()
  for (const raw of ['null', '{', JSON.stringify({ accounts: [profile, null] })]) {
    db.registry.mockResolvedValueOnce(raw)
    const current = start()
    const saved = await current.load()
    if (raw.includes('accounts')) expect(saved.accounts).toEqual([profile])
    await current.save(saved.selected, saved.accounts)
  }
  expect(notice).toHaveBeenCalledTimes(3)
  expect(db.saveRegistry).not.toHaveBeenCalled()
})
