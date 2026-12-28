<script setup lang="ts">
defineProps<{ label: string; title?: string }>()
</script>

<template>
  <button type="button" class="icon" :title="title ?? label" :aria-label="label"><slot/></button>
</template>
