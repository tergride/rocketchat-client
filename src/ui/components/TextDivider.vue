<script setup lang="ts">
import { Separator } from 'reka-ui'
</script>

<template>
  <Separator class="divider"><slot/></Separator>
</template>

<style scoped>
.divider { display: flex; align-items: center; gap: var(--space-12); font-size: var(--text-caption); color: var(--muted); }
.divider::before, .divider::after { content: ''; flex: 1; height: 1px; min-width: 0; background: var(--line); }
</style>
