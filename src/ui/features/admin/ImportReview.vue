<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { importKinds, type ImportApi, type ImportKind, type ImportOperation, type ImportSelection } from '@/domain/admin/imports'
import { ActionButton, CheckField, FormActions, SearchField, SelectField } from '@/ui/components'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'

const { ws, api, operation, records } = defineProps<{ ws: Workspace; api: ImportApi; operation: ImportOperation; records: ImportSelection }>()
const emit = defineEmits<{ back: []; done: [] }>()
const kinds = importKinds.filter(key => records[key].length)
const active = ref<ImportKind>(kinds[0] ?? 'users')
const options = computed(() => kinds.map(value => ({
  value, label: t(`admin.import_${value}`) + ' · ' + records[value].filter(entry => entry.selected).length + ' / ' + records[value].length,
})))
const query = ref('')
const limit = ref(50)
const confirming = ref(false)
const filtered = computed(() => {
  const keyword = query.value.toLowerCase().trim()
  return records[active.value].filter(item => (item.label + ' ' + item.detail).toLowerCase().includes(keyword))
})
const selected = computed(() => kinds.reduce((total, key) => total + records[key].filter(row => row.selected).length, 0))
watch([query, active], () => { limit.value = 50 })
function choose(value: boolean) {
  for (const item of filtered.value) item.selected = value
}
</script>

<template>
  <ConfirmOperation v-if="confirming" :ws="ws" :title="t('admin.startImport')" :target="operation.name" type-name
    :description="t('admin.importWarning')" :execute="() => api.start(operation.id, records)" @cancel="confirming = false" @done="emit('done')">
    <p v-for="group in options" :key="group.value">{{ group.label }}</p>
  </ConfirmOperation>
  <div v-else class="stack">
    <h4>{{ operation.name }}</h4>
    <p class="help">{{ t('admin.importCount', { count: selected, messages: records.messages }) }}</p>
    <SelectField v-if="kinds.length" v-model="active" :options="options" :label="t('admin.importEntries')"/>
    <SearchField v-model="query" :label="t('admin.filter')" :placeholder="t('admin.filter')" :clear-label="t('common.clear')"/>
    <div class="toolbar">
      <ActionButton variant="link" @click="choose(true)">{{ t('admin.pickFiltered') }}</ActionButton>
      <ActionButton variant="link" @click="choose(false)">{{ t('admin.clearFiltered') }}</ActionButton>
    </div>
    <div class="options scroll stack">
      <CheckField v-for="item in filtered.slice(0, limit)" :key="active + item.id" v-model="item.selected">
        <bdi>{{ item.label }}</bdi> <span class="help">{{ item.detail }}</span>
      </CheckField>
      <p v-if="!filtered.length" class="help">{{ t('admin.noResults') }}</p>
      <ActionButton v-if="filtered.length > limit" @click="limit += 50">{{ t('admin.showMore') }}</ActionButton>
    </div>
    <FormActions :disabled="!selected || !ws.online" @cancel="emit('back')" @confirm="confirming = true">{{ t('admin.startImport') }}</FormActions>
  </div>
</template>

<style scoped>
.options { max-height: 36dvh; padding: var(--space-4); overflow-wrap: anywhere; }
</style>
