<script setup lang="ts">
import { ref } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { SupportApi } from '@/domain/support/service'
import type { Department } from '@/domain/support/staff'
import { SearchField } from '@/ui/components'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import { usePagedResults } from '@/ui/composables/usePagedResults'

const { ws, api, chosen } = defineProps<{ ws: Workspace; api: SupportApi; chosen?: Department[] }>()
const emit = defineEmits<{ select: [item: Department] }>()
const query = ref('')
const { busy, items, load, error, total } = usePagedResults(ws, () => query.value,
  offset => api.staff.departments(false, query.value, offset))
</script>

<template>
  <SearchField v-model="query" :label="t('support.searchDepartment')" :placeholder="t('support.searchDepartment')" :clear-label="t('common.clear')"/>
  <WorkspaceResults :count="items.length" :total="total" :busy="busy" :error="error" @load="load">
    <WorkspaceRow v-for="row in items" :key="row.id" :title="row.name" :disabled="chosen?.some(item => item.id === row.id)" @select="emit('select', row)"/>
  </WorkspaceResults>
</template>
