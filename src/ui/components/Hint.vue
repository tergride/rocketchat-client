<script setup lang="ts">
import { computed, ref, watch, type ComponentPublicInstance } from 'vue'
import { TooltipContent, TooltipPortal, TooltipRoot, TooltipTrigger } from 'reka-ui'
import { isRestoringFocus, overlayTarget } from './useOverlay'

const props = defineProps<{ text?: string; disabled?: boolean }>()
const open = ref(false)
let restoring = false
watch(() => props.disabled, disabled => {
  open.value = false
  // Returning focus after dismissal is asynchronous. Suppress the hint until the user moves again.
  restoring = !disabled
})

function show(next: boolean) {
  open.value = next && !props.disabled && !restoring && !isRestoringFocus()
}
const anchor = ref<ComponentPublicInstance>()
const target = computed(() => {
  if (!open.value) return 'body'
  const element: unknown = anchor.value?.$el
  return element instanceof HTMLElement ? overlayTarget(element) : 'body'
})
</script>

<template>
  <slot v-if="!text"/>
  <TooltipRoot v-else :open="open" :disabled="disabled" @update:open="show">
    <TooltipTrigger ref="anchor" as-child @blur="restoring = false" @pointermove="restoring = false"><slot/></TooltipTrigger>
    <TooltipPortal v-if="open" :to="target">
      <TooltipContent class="hint-popup" :side-offset="6" :collision-padding="8">{{ text }}</TooltipContent>
    </TooltipPortal>
  </TooltipRoot>
</template>

<style>
.hint-popup { z-index: var(--layer-tooltip); max-width: min(280px, 100vw - var(--space-16));
  padding: var(--space-6) var(--space-10); border-radius: var(--radius-control);
  font-size: var(--text-caption); font-weight: var(--weight-label); line-height: var(--line-helper);
  background: var(--toast); color: var(--on-solid); box-shadow: var(--shadow-menu);
  max-height: min(45dvh, 240px); overflow: auto; overflow-wrap: anywhere; animation: float-in var(--duration-control) var(--ease-out); }
</style>
