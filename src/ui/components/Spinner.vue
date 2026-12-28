<script setup lang="ts">
import { LoaderCircle } from '@lucide/vue'

defineProps<{ label?: string }>()
</script>

<template>
  <LoaderCircle class="spinner" :role="label ? 'status' : undefined" :aria-label="label" :aria-hidden="!label"/>
</template>

<style scoped>
.spinner { animation: turning var(--duration-spin) linear infinite; }
@keyframes turning { to { transform: rotate(360deg); } }
</style>
