<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui'

defineProps<{ label: string; disabled?: boolean }>()
const value = defineModel<boolean>()
</script>

<template>
  <SwitchRoot v-model="value" class="switch" :disabled="disabled" :aria-label="label">
    <SwitchThumb class="thumb"/>
  </SwitchRoot>
</template>

<style scoped>
.switch { display: flex; flex: none; justify-content: flex-start; width: var(--switch-width);
  height: var(--switch-height); padding: var(--space-2); background: var(--secondary); border-radius: var(--radius-pill); }
.switch[data-state=checked] { background: var(--accent); }
.thumb { height: 100%; aspect-ratio: 1; background: var(--on-solid); border-radius: var(--radius-circle);
  transition: transform var(--duration-control); }
.thumb[data-state=checked] { transform: translateX(calc(var(--switch-width) - var(--switch-height))); }
</style>
