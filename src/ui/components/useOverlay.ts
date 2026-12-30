import { computed, ref, shallowReactive, useTemplateRef } from 'vue'
import { useAndroidBack } from '../../platform/androidBack'

const modals = shallowReactive<HTMLDialogElement[]>([])
export const activeModal = computed(() => modals.at(-1))

export function registerModal(dialog: HTMLDialogElement) {
  modals.push(dialog)
  return () => {
    const index = modals.indexOf(dialog)
    if (index >= 0) modals.splice(index, 1)
  }
}

export function overlayTarget(trigger: HTMLElement | null) {
  const parent = trigger?.closest(':fullscreen, dialog')
  return parent instanceof HTMLElement ? parent : 'body'
}

let restoringFocus = false
export const isRestoringFocus = () => restoringFocus

// Native dialog.close() and focus() both return focus synchronously to a previous control.
export function restoreOverlayFocus(action: () => void) {
  const previous = restoringFocus
  restoringFocus = true
  try { action() } finally { restoringFocus = previous }
}

export function useOverlay() {
  const trigger = useTemplateRef<HTMLButtonElement>('trigger')
  const open = ref(false)
  // Portals outside a native modal dialog are inert.
  const target = computed(() => open.value ? overlayTarget(trigger.value) : 'body')
  useAndroidBack(() => open.value, 7, () => {
    open.value = false
    restoreOverlayFocus(() => trigger.value?.focus({ preventScroll: true }))
  })
  return { open, target }
}
