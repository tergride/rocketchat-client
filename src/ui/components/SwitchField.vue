<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui'

defineProps<{ label: string; disabled?: boolean }>()
const value = defineModel<boolean>()
</script>

<template>
  <SwitchRoot v-model="value" class="switch" :disabled="disabled" :aria-label="label">
    <span class="track"><SwitchThumb class="thumb"/></span>
  </SwitchRoot>
</template>

<style scoped>
.switch { flex: none; min-height: var(--control-mini); border-radius: var(--radius-pill); }
.track { display: flex; width: var(--switch-width); height: var(--switch-height); padding: 3px;
  background: var(--secondary); border-radius: var(--radius-pill); transition: var(--control-transition); }
.switch[data-state=checked] .track { background: var(--accent); }
.switch:hover:not(:disabled) .track { box-shadow: var(--focus-ring); }
.switch[data-state=checked]:hover:not(:disabled) .track { background: var(--accent-strong); }
@media (pointer: coarse) {
  .switch { min-width: var(--target-size); min-height: var(--target-size); }
}
.thumb { height: 100%; aspect-ratio: 1; background: var(--on-solid); border-radius: var(--radius-circle);
  box-shadow: var(--shadow-selected); transition: transform var(--duration-appear) var(--ease-out); }
.thumb[data-state=checked] { transform: translateX(calc(var(--switch-width) - var(--switch-height))); }
</style>
