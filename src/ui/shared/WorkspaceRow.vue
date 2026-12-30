<script setup lang="ts">
import { ChevronRight } from '@lucide/vue'
import { ActionButton } from '@/ui/components'

defineProps<{ title: string; subtitle?: string; detail?: string; disabled?: boolean }>()
defineEmits<{ select: [] }>()
</script>

<template>
  <ActionButton variant="plain" class="workspace-row" :disabled="disabled" @click="$emit('select')">
    <slot name="icon"/>
    <span class="identity">
      <strong>{{ title }}</strong>
      <span class="help" v-if="subtitle">{{ subtitle }}</span>
      <slot/>
    </span>
    <span v-if="detail" class="detail">{{ detail }}</span>
    <ChevronRight class="sm"/>
  </ActionButton>
</template>

<style scoped>
.workspace-row { width: 100%; padding: var(--space-12) var(--space-8); gap: var(--space-10); text-align: left;
  border-bottom: var(--border-line); white-space: normal; font-size: var(--text-small); color: var(--secondary); }
.workspace-row:hover:not(:disabled) { background: var(--hover); }
.identity { min-width: 0; flex: 1; display: grid; gap: var(--space-4); overflow-wrap: anywhere; }
strong { color: var(--ink); font-weight: var(--weight-action); }
.detail { max-width: 32%; font-size: var(--text-caption); }
</style>
