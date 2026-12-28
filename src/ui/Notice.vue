<script setup lang="ts">
defineProps<{ tone?: 'warning' | 'error' }>()
</script>

<template>
  <div class="note" :class="tone" :role="tone === 'error' ? 'alert' : undefined"><slot/></div>
</template>

<style scoped>
.note { border-radius: var(--radius-control); background: var(--fill); padding: var(--space-12) var(--space-16);
  font-size: var(--text-small); line-height: 1.55; color: var(--secondary); overflow-wrap: anywhere; }
.warning { color: var(--warn); background: var(--warn-bg); }
.error { color: var(--danger); background: var(--danger-bg); }
</style>
