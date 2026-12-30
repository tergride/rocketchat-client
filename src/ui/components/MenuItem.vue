<script setup lang="ts">
import { DropdownMenuItem } from 'reka-ui'

defineProps<{ disabled?: boolean; danger?: boolean }>()
const emit = defineEmits<{ select: [] }>()
</script>

<template>
  <DropdownMenuItem as-child :disabled="disabled" @select="emit('select')">
    <button type="button" class="choice-row menu-item" :class="{ danger }" :disabled="disabled"><slot/></button>
  </DropdownMenuItem>
</template>

<style scoped>
.menu-item :slotted(svg) { width: var(--icon-inline); height: var(--icon-inline); }
</style>
