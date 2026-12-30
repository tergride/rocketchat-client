import { describe, expect, it } from 'vitest'
import { hiddenEvent } from '../src/domain/events'
import { memberActions } from '../src/domain/members'
import { fileAllowed, messageActions, type MessageRules } from '../src/domain/permissions'
import { exportMessages } from '../src/domain/room-export'
import { managementRights, validEdit } from '../src/domain/room-settings'
import { message, room, server, user } from './fixtures'

const rules: MessageRules = {
  edit: true, remove: true, pin: true, star: true, editMinutes: 5, deleteMinutes: 20,
  upload: true, direct: false, audio: true, video: true, allow: ['image/*'], deny: ['image/svg+xml'],
}
const peer = { id: 'bob', name: 'Bob', username: 'bob' }

describe('room policies', () => {
  it('respects delivery restrictions, the author and the actual member removal permission', () => {
    const own = message('file', { text: '', editDescription: 'caption' })
    const edit = (channel = room()) => messageActions(own, channel, user, server, () => true, 1100).edit
    expect(edit()).toBe(true)
    expect(edit(room('r', { readOnly: true }))).toBe(false)
    expect(edit(room('r', { blocker: true }))).toBe(false)
    expect(memberActions(room(), user, peer, key => key.startsWith('kick-user-from-any-'))).not.toContain('remove')
    expect(memberActions(room(), user, peer, key => key === 'remove-user')).toContain('remove')
  })

  it('prevents remote role and visibility changes even for an administrator', () => {
    const remote = room('remote', { type: 'p', federated: true, federation: { protocol: 'Matrix' }, roles: ['owner'] })
    const rights = managementRights(remote, () => true)
    expect(rights.edit).toBe(false)
    expect(validEdit(remote, rights, { topic: 'new' })).toBe(false)
    expect(memberActions(remote, user, peer, () => true)).toEqual(['report'])
    expect(memberActions(remote, user, user, () => true)).toEqual([])
  })

  it('applies MIME denials before wildcards and honors disabled direct uploads', () => {
    expect(fileAllowed(room(), 'IMAGE/JPEG; charset=binary', rules)).toBe(true)
    expect(fileAllowed(room(), 'image/svg+xml', rules)).toBe(false)
    expect(fileAllowed(room(), 'application/pdf', rules)).toBe(false)
    expect(fileAllowed(room('direct', { type: 'd' }), 'image/jpeg', rules)).toBe(false)
  })

  it('keeps sending and editing unavailable while separate moderation permissions still apply', () => {
    const policy = { ...server, readOnly: true, messageRules: rules }
    const actions = (allowed: boolean) => messageActions(message(), room(), user, policy, () => allowed, 1000)
    expect(actions(true)).toMatchObject({ edit: false, forward: false, quote: false, remove: true, pin: true })
    expect(actions(false)).toMatchObject({ edit: false, forward: false, quote: false, remove: false, pin: false })
  })

  it('honors distinct time limits and keeps protected content out of forwarding', () => {
    const policy = { ...server, messageRules: rules }
    const after = (age: number) => messageActions(message(), room(), user, policy, (_, fallback) => !!fallback, 1000 + age)
    expect(after(299999).edit).toBe(true)
    expect(after(300000).edit).toBe(false)
    expect(after(300000).remove).toBe(true)
    expect(after(1200000).remove).toBe(false)
    const secret = message('secret', { encrypted: true, unlocked: true, author: peer })
    expect(messageActions(secret, room(), user, policy, () => true, 1100)).toMatchObject({
      forward: false, link: false, report: false, translate: false, edit: false,
    })
  })

  it('does not offer channel moderation in a DM, self-block or blind role escalation', () => {
    const direct = room('dm', { type: 'd', peerId: peer.id })
    expect(memberActions(direct, user, peer, () => true)).toEqual(['block', 'report'])
    expect(memberActions(direct, user, user, () => true)).toEqual([])
    expect(memberActions(room(), user, peer, () => false)).toEqual(['ignore', 'report'])
    expect(memberActions(room(), user, peer, key => key === 'ban-user', true)).toEqual(['unban'])
  })

  it('rechecks room permissions and denies visibility changes for protected rooms', () => {
    for (const fields of [{ encrypted: true }, { abac: true }, { parentId: 'original' }]) {
      const current = room('hidden', { ...fields, type: 'p' })
      expect(validEdit(current, managementRights(current, () => true), { type: 'c' })).toBe(false)
    }
    const edit = managementRights(room(), key => key === 'edit-room')
    expect(validEdit(room(), edit, { topic: 'New' })).toBe(true)
    expect(validEdit(room(), edit, { topic: 'New', readOnly: true })).toBe(false)
  })

  it('merges hidden events from both settings and handles older spellings', () => {
    expect(hiddenEvent('room-changed-topic', ['room_changed_topic'], [])).toBe(true)
    expect(hiddenEvent('user-unmuted', [], ['mute_unmute'])).toBe(true)
    expect(hiddenEvent('room-archived', ['room_changed_topic'], ['uj'])).toBe(false)
  })

  it('exports selected visible messages only and omits protected file keys and addresses', () => {
    const rows = [
      message('kept', { encrypted: true, unlocked: true, text: 'Readable', ciphertext: 'private-data',
        attachments: [{ name: 'note.txt', size: 12, kind: 'document', type: 'text/plain', url: '/private-address',
          encryption: { key: { k: 'secret-key' }, iv: 'iv', hash: 'hash' } }] }),
      message('other', { rid: 'other-room' }), message('locked', { encrypted: true }),
      message('ignored', { author: peer }), message('private', { private: true }), message('omitted'),
    ]
    const data = exportMessages(room('general', { ignored: [peer.id] }), user, rows, new Set(rows.slice(0, -1).map(row => row.id)))
    expect(data.messages.map(item => item._id)).toEqual(['kept'])
    expect(JSON.stringify(data)).not.toMatch(/secret-key|private-address|private-data/)
  })
})
