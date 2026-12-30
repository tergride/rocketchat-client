<script setup lang="ts">
import { DropdownMenuContent, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
import Hint from './Hint.vue'
import { useOverlay } from './useOverlay'

defineProps<{ label: string; align?: 'left' | 'right'; above?: boolean; triggerClass?: string }>()
const { open, target } = useOverlay()
</script>

<template>
  <DropdownMenuRoot v-model:open="open" :modal="false">
    <Hint :text="label" :disabled="open">
      <DropdownMenuTrigger as-child>
        <button ref="trigger" type="button" :class="triggerClass || 'icon'" :aria-label="label">
          <slot name="trigger"/>
        </button>
      </DropdownMenuTrigger>
    </Hint>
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
</style>
