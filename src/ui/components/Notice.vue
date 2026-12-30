<script setup lang="ts">
import { CircleAlert, Info, TriangleAlert } from '@lucide/vue'

defineProps<{ tone?: 'warning' | 'error' }>()
</script>

<template>
  <div class="note" :class="tone" :role="tone === 'error' ? 'alert' : undefined">
    <component :is="tone === 'error' ? CircleAlert : tone === 'warning' ? TriangleAlert : Info" aria-hidden="true"/>
    <div><slot/></div>
  </div>
</template>

<style scoped>
.note { display: flex; gap: var(--space-10); align-items: flex-start; border-radius: var(--radius-control); background: var(--fill); padding: var(--space-12) var(--space-16);
  font-size: var(--text-small); line-height: 1.55; color: var(--secondary); overflow-wrap: anywhere; }
.note > svg { margin-top: var(--space-2); }
.note > div { min-width: 0; }
.warning { color: var(--warn); background: var(--warn-bg); }
.error { color: var(--danger); background: var(--danger-bg); }
</style>
