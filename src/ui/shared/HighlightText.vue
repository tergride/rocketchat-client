<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ text: string; query: string | string[] }>()
const parts = computed(() => {
  const queries = Array.isArray(props.query) ? props.query : [props.query]
  const pattern = queries.map(q => q.trim()).filter(Boolean).sort((a, b) => b.length - a.length)
    .map(q => q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  return pattern ? props.text.split(new RegExp('(' + pattern + ')', 'iu')) : [props.text]
})
</script>

<template>
  <template v-for="(part, index) in parts" :key="index"><mark v-if="index % 2">{{ part }}</mark><template v-else>{{ part }}</template></template>
</template>

<style scoped>
mark { background: var(--accent-bg); color: var(--accent-text); border-radius: var(--radius-inline); font-weight: var(--weight-emphasis); }
</style>
