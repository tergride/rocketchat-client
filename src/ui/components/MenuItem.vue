<script setup lang="ts">
import { DropdownMenuItem } from 'reka-ui'

defineProps<{ disabled?: boolean; danger?: boolean }>()
const emit = defineEmits<{ select: [] }>()
</script>

<template>
  <DropdownMenuItem as-child :disabled="disabled" @select="emit('select')">
    <button type="button" class="menu-item" :class="{ danger }" :disabled="disabled"><slot/></button>
  </DropdownMenuItem>
</template>

<style scoped>
.menu-item { display: flex; width: 100%; justify-content: flex-start; gap: var(--space-10);
  padding: var(--space-8) var(--space-10); min-height: var(--control-list);
  font-size: var(--text-small); font-weight: var(--weight-label); }
.menu-item[data-highlighted] { background: var(--hover); }
.menu-item.danger[data-highlighted] { background: var(--danger-bg); }
.menu-item:focus-visible { outline-offset: -2px; }
.menu-item :slotted(svg) { width: var(--icon-inline); height: var(--icon-inline); }
</style>
