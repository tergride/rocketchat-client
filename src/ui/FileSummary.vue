<script setup lang="ts">
import { Paperclip } from '@lucide/vue'
import { sizeLabel } from '../domain/settings'

defineProps<{ name: string; size: number }>()
</script>

<template>
  <div class="file-summary">
    <Paperclip class="sm"/>
    <span class="clip">{{ name }}</span>
    <span class="muted">{{ sizeLabel(size) }}</span>
    <slot/>
  </div>
</template>

<style scoped>
.file-summary { display: flex; align-items: center; gap: var(--space-8); min-width: 0; }
.muted { font-size: var(--text-caption); white-space: nowrap; }
</style>
