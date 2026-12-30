<script setup lang="ts">
import { ContextMenuContent, ContextMenuPortal, ContextMenuRoot, ContextMenuTrigger } from 'reka-ui'
import { computed, ref, type ComponentPublicInstance } from 'vue'
import { useAndroidBack } from '@/platform/androidBack'
import { overlayTarget } from './useOverlay'

defineProps<{ label: string }>()
const open = ref(false)
const anchor = ref<ComponentPublicInstance>()
const target = computed(() => {
  const element: unknown = open.value && anchor.value?.$el
  return element instanceof HTMLElement ? overlayTarget(element) : 'body'
})
useAndroidBack(() => open.value, 7, () => { open.value = false })
</script>

<template>
  <ContextMenuRoot v-model:open="open" :modal="false">
    <ContextMenuTrigger ref="anchor" as-child><slot/></ContextMenuTrigger>
    <ContextMenuPortal v-if="open" :to="target">
      <ContextMenuContent :aria-label="label" class="popup popover" :collision-padding="8" loop><slot name="menu"/></ContextMenuContent>
    </ContextMenuPortal>
  </ContextMenuRoot>
</template>
