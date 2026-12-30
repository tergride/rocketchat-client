<script setup lang="ts">
import SwitchField from './SwitchField.vue'
import { provideSetting } from './useSetting'

const props = defineProps<{ label: string; display?: boolean; disabled?: boolean }>()
const enabled = defineModel<boolean>()
const id = provideSetting(props)
</script>

<template>
  <div class="setting" :class="{ disabled }">
    <component :is="display ? 'span' : 'label'" class="caption" :for="display ? undefined : id">{{ label }}</component>
    <slot><SwitchField :id="id" v-model="enabled" :label="label" :disabled="disabled"/></slot>
  </div>
</template>

<style scoped>
.setting { display: flex; align-items: center; justify-content: space-between; gap: var(--space-12);
  min-height: var(--setting-height); color: var(--text); font-size: var(--text-small);
  --field-width: min(48%, 212px); --field-height: var(--control-sm); --field-font: var(--text-small); }
.setting + .setting { border-top: var(--border-line); }
.caption { flex: 1; min-width: 0; overflow-wrap: anywhere; padding-block: var(--space-12); }
label { cursor: pointer; }
.disabled label { color: var(--muted); cursor: default; }
.setting :slotted(b) { white-space: nowrap; }
@media (max-width: 760px) {
  .setting { --field-height: var(--control-md); --field-width: min(54%, 212px); }
}
</style>
