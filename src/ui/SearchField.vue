<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Search, X } from '@lucide/vue'
import IconButton from './IconButton.vue'

const props = defineProps<{
  label: string
  placeholder?: string
  clearLabel: string
  filter?: boolean
  autofocus?: boolean
}>()
const query = defineModel<string>({ required: true })
const field = ref<HTMLInputElement>()

function clear() {
  query.value = ''
  field.value?.focus()
}
function escape(event: KeyboardEvent) {
  if (props.filter) {
    event.stopPropagation()
    clear()
  }
}
onMounted(() => { if (props.autofocus) field.value?.focus() })
</script>

<template>
  <div class="control search-field" :class="{ filter }">
    <Search/>
    <input ref="field" v-model="query" type="search" :aria-label="label" :placeholder="placeholder ?? label"
      :data-focus="autofocus ? '' : undefined" @keydown.esc="escape"/>
    <IconButton v-if="query" :label="clearLabel" @click="clear"><X class="sm"/></IconButton>
    <slot v-else/>
  </div>
</template>

<style scoped>
.search-field { padding-block: 0; gap: var(--space-8); }
.search-field .icon { width: 26px; height: 26px; }
.filter { flex: 1; min-height: 38px; padding-inline: var(--space-12) var(--space-8);
  color: var(--muted); border-color: var(--line); box-shadow: var(--shadow-selected); }
.filter input { font-size: var(--text-small); }
.filter svg { width: 16px; height: 16px; }
@media (max-width: 760px) {
  .filter { min-height: var(--control-md); }
  .filter input { font-size: var(--text-large); }
}
</style>
