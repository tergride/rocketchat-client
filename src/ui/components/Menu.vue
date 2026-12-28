<script setup lang="ts">
import { DropdownMenuContent, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
import { useOverlay } from './useOverlay'

defineProps<{ label: string; align?: 'left' | 'right'; above?: boolean; triggerClass?: string }>()
const { open, target } = useOverlay()
</script>

<template>
  <DropdownMenuRoot v-model:open="open" :modal="false">
    <DropdownMenuTrigger as-child>
      <button ref="trigger" type="button" :class="triggerClass || 'icon'" :title="label" :aria-label="label">
        <slot name="trigger"/>
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuPortal :to="target">
      <DropdownMenuContent class="popup popover" :aria-label="label" :align="align === 'left' ? 'start' : 'end'"
        :side="above ? 'top' : 'bottom'" :side-offset="5" :collision-padding="8" loop>
        <slot/>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>

<style>
.popup { z-index: var(--layer-popover); min-width: var(--menu-width); overflow: auto;
  max-height: min(80dvh, var(--reka-dropdown-menu-content-available-height, 560px));
  max-width: calc(100vw - var(--space-16)); }
.popup hr { border: 0; border-top: var(--border-line); margin: var(--space-6) calc(-1 * var(--space-6)); }
</style>
