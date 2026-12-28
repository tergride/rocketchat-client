<script setup lang="ts">
import SwitchField from './SwitchField.vue'

defineProps<{ label: string; display?: boolean; disabled?: boolean }>()
const enabled = defineModel<boolean>()
</script>

<template>
  <component :is="display ? 'div' : 'label'" class="setting">
    <span>{{ label }}</span>
    <slot><SwitchField v-model="enabled" :label="label" :disabled="disabled"/></slot>
  </component>
</template>

<style scoped>
.setting { display: flex; align-items: center; justify-content: space-between; gap: var(--space-12);
  min-height: var(--control-md); padding: var(--space-8) 0; color: var(--text); font-size: var(--text-small); }
.setting + .setting { border-top: var(--border-line); }
.setting > span { min-width: 0; overflow-wrap: anywhere; }
.setting :slotted(select), .setting :slotted(.input) {
  flex-shrink: 0; min-height: var(--control-sm); padding: var(--space-6) var(--space-10); font-size: var(--text-small); max-width: 54%;
}
.setting :slotted(b) { white-space: nowrap; }
@media (max-width: 760px) {
  .setting { min-height: var(--control-lg); }
  .setting :slotted(select) { max-width: 64%; }
}
</style>
