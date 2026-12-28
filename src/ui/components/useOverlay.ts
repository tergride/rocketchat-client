import { computed, ref, useTemplateRef } from 'vue'
import { useAndroidBack } from '../../platform/androidBack'

export function useOverlay() {
  const trigger = useTemplateRef<HTMLButtonElement>('trigger')
  const open = ref(false)
  // Portals outside a native modal dialog are inert.
  const target = computed(() => trigger.value?.closest('dialog') ?? 'body')
  useAndroidBack(() => open.value, 7, () => {
    open.value = false
    trigger.value?.focus({ preventScroll: true })
  })
  return { open, target }
}
