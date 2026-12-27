import { isTauri, type PluginListener } from '@tauri-apps/api/core'
import { onBackButtonPress } from '@tauri-apps/api/app'
import { watch } from 'vue'
import { android } from '../domain/settings'

const layers = new Map<symbol, { priority: number; back: () => void }>()
let listener: PluginListener | undefined
let pending = Promise.resolve()

function handleBack() {
  let top: { priority: number; back: () => void } | undefined
  for (const step of layers.values()) if (!top || top.priority <= step.priority) top = step
  top?.back()
}

function updateListener() {
  // Unregister at the root so Android can provide its normal back-to-home behavior.
  pending = pending.then(async () => {
    if (layers.size && !listener) listener = await onBackButtonPress(handleBack)
    else if (!layers.size && listener) {
      await listener.unregister()
      listener = undefined
    }
  }).catch(() => { listener = undefined })
}

export function useAndroidBack(active: () => boolean, priority: number, back: () => void) {
  if (!android || !isTauri()) return
  const key = Symbol()
  watch(active, (enabled, _, cleanup) => {
    if (!enabled) return
    layers.set(key, { priority, back })
    updateListener()
    cleanup(() => {
      layers.delete(key)
      updateListener()
    })
  }, { immediate: true })
}
