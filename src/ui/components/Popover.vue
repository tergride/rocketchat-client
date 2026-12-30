<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger, VisuallyHidden } from 'reka-ui'
import DialogFrame from './DialogFrame.vue'
import Hint from './Hint.vue'
import { useOverlay } from './useOverlay'

defineProps<{ label: string; align?: 'left' | 'right'; above?: boolean; triggerClass?: string; sheet?: boolean; description?: string; includeTriggerText?: boolean }>()
const { open, target } = useOverlay()
function close() { open.value = false }
</script>

<template>
  <template v-if="sheet">
    <button ref="trigger" type="button" :aria-label="includeTriggerText ? undefined : label" :aria-description="description" :class="triggerClass || 'icon'" aria-haspopup="dialog"
      :aria-expanded="open" @click="open = true">
      <VisuallyHidden v-if="includeTriggerText">{{ label }} · </VisuallyHidden>
      <slot name="trigger"/>
    </button>
    <DialogFrame v-if="open" sheet :title="label" @close="close"><slot :close="close"/></DialogFrame>
  </template>
  <PopoverRoot v-else v-model:open="open">
    <Hint :text="label" :disabled="open">
      <PopoverTrigger as-child>
        <button type="button" ref="trigger" :aria-label="includeTriggerText ? undefined : label" :aria-description="description" :class="triggerClass || 'icon'">
          <VisuallyHidden v-if="includeTriggerText">{{ label }} · </VisuallyHidden>
          <slot name="trigger"/>
        </button>
      </PopoverTrigger>
    </Hint>
    <PopoverPortal :to="target">
      <PopoverContent class="popover floating" :aria-label="label" :align="align === 'left' ? 'start' : 'end'"
        :side="above ? 'top' : 'bottom'" :side-offset="5" :collision-padding="8">
        <slot :close="close"/>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<style>
.floating { z-index: var(--layer-popover); max-height: var(--reka-popover-content-available-height);
  max-width: calc(100vw - var(--space-16)); overflow: auto; }
</style>
