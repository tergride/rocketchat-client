<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { useOverlay } from './useOverlay'

defineProps<{ label: string; align?: 'left' | 'right'; above?: boolean; triggerClass?: string }>()
const { open, target } = useOverlay()
function close() { open.value = false }
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger as-child>
      <button type="button" ref="trigger" :title="label" :aria-label="label" :class="triggerClass || 'icon'">
        <slot name="trigger"/>
      </button>
    </PopoverTrigger>
    <PopoverPortal :to="target">
      <PopoverContent class="popover floating" :aria-label="label" :align="align === 'left' ? 'start' : 'end'"
        :side="above ? 'top' : 'bottom'" :side-offset="5" :collision-padding="8">
        <slot :close="close"/>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<style scoped>
.floating { z-index: var(--layer-popover); max-height: var(--reka-popover-content-available-height);
  max-width: calc(100vw - var(--space-16)); overflow: auto; }
</style>
