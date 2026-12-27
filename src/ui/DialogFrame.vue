<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue'
import { X } from '@lucide/vue'
import { useAndroidBack } from './androidBack'
defineProps<{ title: string; wide?: boolean; sheet?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const element = ref<HTMLDialogElement>()
useAndroidBack(() => true, 5, () => emit('close'))
onMounted(() => {
  element.value?.showModal()
  element.value?.querySelector<HTMLElement>('[data-focus]')?.focus()
})
onBeforeUnmount(() => element.value?.close())
</script>

<template>
  <dialog ref="element" :aria-label="title" :class="{ wide, sheet }" @cancel.prevent="emit('close')" @click.self="emit('close')">
    <div class="frame">
      <header class="flex">
        <h2 class="grow">{{ title }}</h2>
        <button type="button" class="icon" aria-label="Закрыть" @click="emit('close')"><X /></button>
      </header>
      <div class="content scroll"><slot /></div>
    </div>
  </dialog>
</template>

<style scoped>
dialog { color: var(--ink); background: transparent; padding: 0; border: none; max-width: calc(100vw - 32px); max-height: 95dvh; width: 456px; overflow: visible; }
dialog[open] { animation: appear .16s ease-out; }
dialog::backdrop { background: #11193166; backdrop-filter: blur(2px); }
.frame { display: flex; flex-direction: column; max-height: min(91dvh, 880px); background: var(--canvas); border: 1px solid var(--line); border-radius: 18px; box-shadow: var(--shadow); }
header { padding: 18px 19px 16px 25px; flex-shrink: 0; }
.content { padding: 4px 25px 25px; }
.wide { width: 788px; }
.wide .content { padding: 0; border-top: 1px solid var(--line); }
@media (max-width: 760px) {
  dialog { max-width: calc(100vw - 20px); }
  dialog.sheet, dialog.wide { inset: auto 0 0; margin: 0; max-width: none; width: 100%; }
  .sheet .frame, .wide .frame { border-radius: 20px 20px 0 0; padding-bottom: var(--safe-bottom); }
  header { padding: 12px 11px 11px 19px; }
  .content { padding: 4px 19px 21px; }
}
</style>
