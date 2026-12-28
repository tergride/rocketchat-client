<script setup lang="ts">
defineProps<{ count?: number | string; subtle?: boolean }>()
</script>

<template>
  <span class="count" :class="{ subtle }">
    <slot/>{{ typeof count === 'number' && count > 99 ? '99+' : count }}
  </span>
</template>

<style scoped>
.count { display: inline-flex; flex: none; align-items: center; justify-content: center; gap: var(--space-4);
  min-width: 19px; min-height: 19px; padding: 0 var(--space-6); white-space: nowrap; vertical-align: middle;
  color: var(--on-solid); background: var(--accent); border-radius: var(--radius-control);
  font-size: var(--text-time); font-weight: var(--weight-bold); line-height: var(--line-label); }
.subtle { background: var(--accent-bg); color: var(--accent-text); }
</style>
