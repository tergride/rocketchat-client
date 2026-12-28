import { reactive, watch } from 'vue'
import type { Preferences } from '../domain/settings'
import { updates, type Offer } from '../platform/updates'
import { isTauri } from '../platform/device'

declare const __APP_VERSION__: string

type Status = 'idle' | 'checking' | 'current' | 'available' | 'installing' | 'failed' | 'installFailed'

export function applicationUpdates(prefs: Preferences, announce: () => void) {
  const state = reactive({ current: __APP_VERSION__, status: 'idle' as Status, offer: null as Offer | null })
  let generation = 0

  async function check() {
    if (state.status === 'installing') return
    const id = ++generation
    const previous = state.offer?.version
    state.status = 'checking'
    try {
      const offer = await updates.check(prefs.betaUpdates)
      if (id !== generation) return
      state.offer = offer
      state.status = offer ? 'available' : 'current'
      if (offer && previous !== offer.version) announce()
    } catch {
      if (id === generation) state.status = 'failed'
    }
  }

  async function install() {
    const offer = state.offer
    if (!offer?.installable || state.status === 'installing' || state.status === 'checking') return
    state.status = 'installing'
    try { await updates.install(prefs.betaUpdates, offer.version) }
    catch { state.status = 'installFailed' }
  }

  async function release() {
    if (!state.offer) return
    try { await updates.release(state.offer.version) }
    catch { state.status = 'failed' }
  }

  function start() {
    if (!isTauri()) return
    void updates.current().then(version => { state.current = version }).catch(() => undefined)
    const automatic = () => {
      if (prefs.autoUpdates && state.status !== 'checking') void check()
    }
    const stop = watch(() => [prefs.betaUpdates, prefs.autoUpdates] as const, ([beta, enabled], [oldBeta]) => {
      if (state.status === 'installing') return
      if (beta !== oldBeta || !enabled) {
        ++generation
        state.offer = null
        state.status = 'idle'
      }
      automatic()
    }, { flush: 'sync' })
    automatic()
    const timer = setInterval(automatic, 6 * 60 * 60_000)
    return () => { ++generation; stop(); clearInterval(timer) }
  }

  return { state, start, check, install, release }
}
