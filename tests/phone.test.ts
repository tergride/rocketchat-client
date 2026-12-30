import { describe, expect, it, vi } from 'vitest'
import { PhoneDirectory } from '../src/rocket/phone'
import { Transport } from '../src/rocket/transport'

describe('Historical calls', () => {
  it('only accepts history for the signed-in user and the requested call', async () => {
    const transport = new Transport('https://example.test')
    const directory = new PhoneDirectory(transport, 'me')
    const item = { _id: 'log', uid: 'me', ts: 12000, type: 'media-call', direction: 'inbound',
      state: 'not-answered', external: false, contactId: 'target', contactUsername: 'before' }
    const get = vi.spyOn(transport, 'get').mockResolvedValue({ item })
    expect(await directory.item('log')).toMatchObject({ state: 'not-answered', userId: 'target' })
    get.mockResolvedValueOnce({ item: { ...item, callId: 'ref', state: 'prevented' },
      call: { _id: 'ref', preventedBy: { text: 'Not available' } } })
    expect(await directory.call('ref')).toMatchObject({ id: 'log', preventedBy: 'Not available' })
    expect(get).toHaveBeenLastCalledWith('call-history.info', { callId: 'ref' })
    for (const change of [{ callId: 'wrong' }, { callId: 'ref', uid: 'other' }]) {
      get.mockResolvedValueOnce({ item: { ...item, ...change } })
      await expect(directory.call('ref')).rejects.toMatchObject({ reason: 'invalid' })
    }
    for (const change of [{ _id: 'other' }, { uid: 'other' }, { contactId: '' }, { state: 'new' }]) {
      get.mockResolvedValueOnce({ item: { ...item, ...change } })
      await expect(directory.item('log')).rejects.toMatchObject({ reason: 'invalid' })
    }
  })
})
