<script setup lang="ts">
defineProps<{
  variant?: 'primary' | 'negative' | 'danger'
  small?: boolean
  type?: 'button' | 'submit'
}>()
</script>

<template>
  <button :type="type ?? 'button'" class="btn" :class="[variant, { small }]"><slot/></button>
</template>

<style scoped>
.btn { min-height: var(--control-md); padding: var(--space-8) var(--space-16);
  font-size: var(--text-small); font-weight: var(--weight-action);
  background: var(--canvas); color: var(--text); border: var(--border-control); }
.btn:hover:not(:disabled) { background: var(--hover); }
.btn.primary { background: var(--accent); color: var(--on-solid); border-color: transparent; }
.btn.primary:hover:not(:disabled) { background: var(--accent-strong); }
.btn.negative { background: var(--danger-solid); border-color: transparent; color: var(--on-solid); }
.btn.negative:hover:not(:disabled) { background: var(--danger-strong); }
.btn.small { min-height: var(--control-sm); font-size: var(--text-caption); padding: var(--space-6) var(--space-12); }
.btn.danger { color: var(--danger); }
</style>
