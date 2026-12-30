<script setup lang="ts" generic="T extends { id: string; name: string }">
import { ref } from 'vue'
import { ChevronDown, ChevronUp, X } from '@lucide/vue'
import type { Workspace } from '@/app/sessions/workspace'
import { t } from '@/i18n'
import type { Results } from '@/domain/results'
import { ActionButton, SearchField } from '@/ui/components'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'

const { ws, label, read, single, exclude } = defineProps<{
  ws: Workspace; label: string; single?: boolean; exclude?: string
  read: (query: string, offset: number) => Promise<Results<T>>
}>()
const selected = defineModel<T[]>({ required: true })
const search = ref('')
const expanded = ref(false)
const { items, total, busy, error, load } = usePagedResults<T>(ws, () => [expanded.value, search.value],
  offset => expanded.value ? read(search.value, offset) : Promise.resolve({ items: [], total: 0 }))
function add(person: T) {
  if (selected.value.some(row => row.id === person.id) || person.id === exclude) return
  selected.value = single ? [person] : [...selected.value, person]
  if (single) { expanded.value = false; search.value = '' }
}
</script>

<template>
  <div class="field">
    <ActionButton variant="link" :aria-expanded="expanded" @click="expanded = !expanded">
      <ChevronUp v-if="expanded"/><ChevronDown v-else/> {{ label }}
    </ActionButton>
    <div v-if="selected.length" class="actions">
      <ActionButton v-for="row in selected" :key="row.id" small :aria-label="t('common.remove') + ' · ' + row.name"
        @click="selected = selected.filter(item => item.id !== row.id)">{{ row.name }}<X/></ActionButton>
    </div>
    <template v-if="expanded">
      <SearchField v-model="search" :label="label" :placeholder="t('common.search')" :clear-label="t('common.clear')"/>
      <WorkspaceResults :count="items.length" :total="total" :busy="busy" :error="error" @load="load">
        <WorkspaceRow v-for="row in items" :key="row.id" :title="row.name" :disabled="row.id === exclude || selected.some(item => item.id === row.id)"
          @select="add(row)"/>
      </WorkspaceResults>
    </template>
  </div>
</template>
