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
  disabled?: boolean
}>()
const query = defineModel<string>({ required: true })
const field = ref<HTMLInputElement>()

function clear() {
  query.value = ''
  field.value?.focus()
}
function escape(event: KeyboardEvent) {
  if (event.isComposing || !query.value) return
  event.preventDefault()
  event.stopPropagation()
  clear()
}
onMounted(() => { if (props.autofocus) field.value?.focus() })
</script>

<template>
  <div class="control search-field" :class="{ filter }">
    <Search/>
    <input ref="field" v-model="query" type="search" :disabled="disabled" :aria-label="label" :placeholder="placeholder ?? label"
      :data-focus="autofocus ? '' : undefined" @keydown.esc="escape"/>
    <IconButton v-if="query" :disabled="disabled" :label="clearLabel" @click="clear"><X class="sm"/></IconButton>
    <slot v-else/>
  </div>
</template>

<style scoped>
.search-field { padding-block: 0; gap: var(--space-8); }
.search-field .icon { width: var(--control-mini); height: var(--control-mini); }
.filter { flex: 1; min-height: var(--control-list); padding-inline: var(--space-12) var(--space-8);
  color: var(--muted); border-color: var(--line); box-shadow: var(--shadow-selected); }
.filter input { font-size: var(--text-small); }
.filter svg { width: var(--icon-inline); height: var(--icon-inline); }
@media (max-width: 760px) {
  .filter { min-height: var(--control-md); }
  .filter input { font-size: var(--text-large); }
}
</style>
