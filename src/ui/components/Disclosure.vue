<script setup lang="ts">
import { ChevronRight } from '@lucide/vue'
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'

defineProps<{ label: string; detail?: string }>()
</script>

<template>
  <CollapsibleRoot class="disclosure">
    <CollapsibleTrigger class="summary">
      <ChevronRight class="sm" aria-hidden="true"/>
      <span class="grow">{{ label }}</span>
      <span v-if="detail" class="detail">{{ detail }}</span>
    </CollapsibleTrigger>
    <CollapsibleContent class="body"><slot/></CollapsibleContent>
  </CollapsibleRoot>
</template>

<style scoped>
.disclosure { font-size: var(--text-small); }
.summary { width: 100%; padding: var(--space-8); min-height: var(--control-md); color: var(--text);
  font-weight: var(--weight-medium); overflow-wrap: anywhere; }
.summary:hover { background: var(--hover); }
.summary svg { transition: transform var(--duration-appear); color: var(--muted); }
.summary[data-state=open] svg { transform: rotate(90deg); color: var(--accent-text); }
.detail { color: var(--secondary); white-space: nowrap; font-variant-numeric: tabular-nums; }
.body { overflow: hidden; padding-inline: var(--space-24) var(--space-8); }
.body[data-state=open] { animation: expand var(--duration-appear) ease-out; }
.body[data-state=closed] { animation: expand var(--duration-control) ease-in reverse; }
@keyframes expand { from { height: 0; opacity: 0; } to { height: var(--reka-collapsible-content-height); opacity: 1; } }
</style>
