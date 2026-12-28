<script setup lang="ts">
import { t } from '@/i18n'
import { onMounted, onBeforeUnmount, ref } from 'vue'
import { FocusScope } from 'reka-ui'
import { X } from '@lucide/vue'
import { useAndroidBack } from '../../platform/androidBack'
import IconButton from './IconButton.vue'

defineProps<{ title: string; wide?: boolean; sheet?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const element = ref<HTMLDialogElement>()
useAndroidBack(() => true, 5, () => emit('close'))
onMounted(() => {
  const dialog = element.value
  if (!dialog) return
  dialog.showModal()
  const initial = dialog.querySelector<HTMLElement>('[data-focus]:not(:disabled)')
    ?? dialog.querySelector<HTMLElement>('[data-dialog-close]')
  initial?.focus({ preventScroll: true })
})
onBeforeUnmount(() => element.value?.close())
</script>

<template>
  <dialog ref="element" :aria-label="title" :class="{ wide, sheet }" @cancel.prevent="emit('close')" @click.self="emit('close')">
    <FocusScope class="frame" loop @mount-auto-focus.prevent @unmount-auto-focus.prevent>
      <header class="flex">
        <h2 class="grow">{{ title }}</h2>
        <IconButton data-dialog-close :label="t('common.close')" @click="emit('close')"><X /></IconButton>
      </header>
      <div class="content scroll"><slot /></div>
    </FocusScope>
  </dialog>
</template>

<style scoped>
dialog { color: var(--ink); background: transparent; padding: 0; border: none;
  max-width: calc(100vw - var(--space-32)); max-height: 95dvh; width: 456px; overflow: visible; }
dialog[open] { animation: appear var(--duration-appear) ease-out; }
dialog::backdrop { background: var(--backdrop); backdrop-filter: blur(2px); }
.frame { display: flex; overflow: hidden; flex-direction: column; max-height: min(91dvh, 880px);
  background: var(--canvas); border: var(--border-line); border-radius: var(--radius-dialog);
  box-shadow: var(--shadow); }
header { padding: var(--space-16) var(--space-20) var(--space-16) var(--dialog-gutter); flex-shrink: 0; }
.content { padding: var(--space-4) var(--dialog-gutter) var(--dialog-gutter); }
.wide { width: 788px; }
.wide .content { padding: 0; border-top: var(--border-line); }
@media (max-width: 760px) {
  dialog { max-width: calc(100vw - var(--space-20)); }
  dialog.sheet, dialog.wide { inset: auto 0 0; margin: 0; max-width: none; width: 100%; }
  .sheet .frame, .wide .frame { border-radius: var(--radius-dialog) var(--radius-dialog) 0 0;
    padding-bottom: var(--safe-bottom); }
  header { padding: var(--space-12) var(--space-12) var(--space-12) var(--dialog-gutter); }
}
</style>
