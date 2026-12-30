<script setup lang="ts">
import { t } from '@/i18n'
import { onMounted, onBeforeUnmount, ref } from 'vue'
import { FocusScope } from 'reka-ui'
import { X } from '@lucide/vue'
import { useAndroidBack } from '../../platform/androidBack'
import IconButton from './IconButton.vue'
import { registerModal, restoreOverlayFocus } from './useOverlay'

defineProps<{ title: string; wide?: boolean; sheet?: boolean; viewer?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const element = ref<HTMLDialogElement>()
let unregister: (() => void) | undefined
useAndroidBack(() => true, 5, () => emit('close'))
onMounted(() => {
  const dialog = element.value
  if (!dialog) return
  dialog.showModal()
  unregister = registerModal(dialog)
  const initial = dialog.querySelector<HTMLElement>('[data-focus]:not(:disabled)')
    ?? dialog.querySelector<HTMLElement>('[data-dialog-close]')
  initial?.focus({ preventScroll: true })
})
onBeforeUnmount(() => {
  unregister?.()
  restoreOverlayFocus(() => element.value?.close())
})
</script>

<template>
  <dialog ref="element" :aria-label="title" :class="{ wide, sheet, viewer }" @cancel.prevent="emit('close')" @click.self="emit('close')">
    <FocusScope class="frame" loop @mount-auto-focus.prevent @unmount-auto-focus.prevent>
      <header class="flex">
        <h2 class="grow" :class="{ clip: viewer }">{{ title }}</h2>
        <slot name="actions"/>
        <IconButton data-dialog-close title="" :label="t('common.close')" @click="emit('close')"><X /></IconButton>
      </header>
      <div class="content scroll" @click.self="viewer && emit('close')"><slot /></div>
    </FocusScope>
  </dialog>
</template>

<style scoped>
dialog { color: var(--ink); background: transparent; padding: 0; border: none;
  max-width: calc(100vw - var(--space-32)); max-height: 95dvh; width: 456px; overflow: visible; }
dialog[open] .frame { animation: appear var(--duration-appear) var(--ease-out); }
dialog[open]::backdrop { animation: fade-in var(--duration-appear) ease-out; }
@keyframes fade-in { from { opacity: 0; } }
dialog::backdrop { background: var(--backdrop); backdrop-filter: blur(2px); }
.frame { display: flex; overflow: hidden; flex-direction: column; max-height: min(91dvh, 880px);
  background: var(--canvas); border: var(--border-line); border-radius: var(--radius-dialog);
  box-shadow: var(--shadow); }
header { padding: var(--space-16) var(--space-20) var(--space-16) var(--dialog-gutter); flex-shrink: 0; }
.content { padding: var(--space-4) var(--dialog-gutter) var(--dialog-gutter); }
.wide { width: 788px; }
.wide .content { padding: 0; border-top: var(--border-line); }
dialog.viewer { margin: 0; width: 100vw; height: 100dvh; max-width: none; max-height: none; }
.viewer::backdrop { background: var(--viewer-backdrop); }
.viewer .frame { height: 100%; max-height: none; background: transparent; color: var(--on-solid);
  border: none; border-radius: 0; box-shadow: none; padding-block: var(--safe-top) var(--safe-bottom); }
.viewer header :deep(.icon) { color: var(--on-solid); background: var(--overlay-control); }
.viewer header :deep(.icon:hover) { background: var(--image-control-hover); }
.viewer h2 { font-size: var(--text-body); }
.viewer .content { display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); min-height: 0; flex: 1; place-items: center; padding: 0; }
@media (max-width: 760px) {
  dialog { max-width: calc(100vw - var(--space-20)); }
  dialog.sheet, dialog.wide { inset: auto 0 0; margin: 0; max-width: none; width: 100%; }
  .sheet .frame, .wide .frame { border-radius: var(--radius-dialog) var(--radius-dialog) 0 0;
    padding-bottom: var(--safe-bottom); }
  header { padding: var(--space-12) var(--space-12) var(--space-12) var(--dialog-gutter); }
}
</style>
