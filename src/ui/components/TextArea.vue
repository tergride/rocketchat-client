<script setup lang="ts">
import { ref } from 'vue'

defineProps<{ label: string; rows?: number; embedded?: boolean }>()
const value = defineModel<string>({ required: true })
const element = ref<HTMLTextAreaElement>()
defineExpose({ element, focus: () => element.value?.focus() })
</script>

<template>
  <textarea ref="element" v-model="value" :class="embedded ? 'embedded' : 'input'" :rows="rows" :aria-label="label"/>
</template>

<style scoped>
.embedded { padding: 7px var(--space-8); min-height: var(--editor-control); line-height: 22px;
  font-size: var(--text-message); outline: none; overflow-y: auto; }
@media (max-width: 760px) {
  .embedded { padding-inline: var(--space-4); font-size: var(--text-large); }
}
</style>
