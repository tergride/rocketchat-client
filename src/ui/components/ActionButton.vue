<script setup lang="ts">
defineProps<{
  variant?: 'primary' | 'negative' | 'danger' | 'plain' | 'link'
  small?: boolean
  large?: boolean
  type?: 'button' | 'submit'
}>()
</script>

<template>
  <button :type="type ?? 'button'" :class="[variant, { btn: variant !== 'plain' && variant !== 'link', small, large }]"><slot/></button>
</template>

<style scoped>
.btn { min-height: var(--control-md); padding: var(--space-8) var(--space-16);
  font-size: var(--text-small); font-weight: var(--weight-action);
  background: var(--canvas); color: var(--text); border: var(--border-control); }
.btn:hover:not(:disabled) { background: var(--hover); border-color: var(--control-edge); }
.btn:not(:disabled):active { box-shadow: none; }
.btn.large { min-height: var(--control-lg); font-size: var(--text-body); gap: var(--space-12); }
.link { font-weight: var(--weight-medium); color: var(--accent-text); }
.link:hover:not(:disabled) { text-decoration: underline; text-underline-offset: var(--space-2); }
.link.danger { color: var(--danger); }
.btn.primary { box-shadow: var(--shadow-primary); background: var(--accent); color: var(--on-solid); border-color: transparent; }
.btn.primary:hover:not(:disabled) { background: var(--accent-strong); border-color: transparent; }
.btn.negative { background: var(--danger-solid); border-color: transparent; color: var(--on-solid); }
.btn.negative:hover:not(:disabled) { background: var(--danger-strong); border-color: transparent; }
.btn.small { min-height: var(--control-sm); font-size: var(--text-caption); padding: var(--space-6) var(--space-12); }
.btn.danger { color: var(--danger); }
.btn.danger:hover:not(:disabled) { background: var(--danger-bg); border-color: var(--danger); }
</style>
