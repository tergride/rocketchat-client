<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { ArrowDownWideNarrow, ArrowUpNarrowWide, RefreshCw } from '@lucide/vue'
import type { Department, StaffMember } from '@/domain/support/staff'
import { loadOrder, type LoadOrder } from '@/domain/support/reports'
import type { SupportApi } from '@/domain/support/service'
import type { Workspace } from '@/app/sessions/workspace'
import { t } from '@/i18n'
import { CheckField, CountBadge, IconButton, SelectField } from '@/ui/components'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import { presenceLabel } from '@/ui/shared/format'
import DepartmentFilter from './DepartmentFilter.vue'
import MemberSelector from './MemberSelector.vue'

const { ws, api } = defineProps<{ ws: Workspace; api: SupportApi }>()
const department = shallowRef<Department>()
const agent = shallowRef<StaffMember[]>([])
const includeOffline = ref(true)
const order = ref<LoadOrder>('count')
const descending = ref(true)
const canFilter = computed(() => ws.management.allowed('transfer-livechat-guest') || ws.management.allowed('edit-omnichannel-contact'))
const options = computed(() => loadOrder.map(value => ({ value, label: t(`support.loadOrder_${value}`) })))
const filters = computed(() => ({
  agentId: canFilter.value ? agent.value[0]?.id : undefined, departmentId: department.value?.id, includeOffline: includeOffline.value,
  order: order.value, descending: descending.value,
}))
const { items, total, busy, error, load, reset } = usePagedResults(ws, () => filters.value, offset => api.reports.workload(filters.value, offset))
</script>

<template>
  <div class="stack">
    <DepartmentFilter v-if="ws.management.allowed('view-livechat-departments')" v-model="department" :ws="ws" :api="api"/>
    <MemberSelector v-if="canFilter" v-model="agent" single :ws="ws" :label="t('support.chooseOperator')"
      :read="(text, offset) => api.staff.members('agent', text, offset)"/>
    <CheckField v-model="includeOffline">{{ t('support.includeOffline') }}</CheckField>
    <div class="toolbar">
      <SelectField v-model="order" :label="t('support.reportSort')" :options="options"/>
      <IconButton :label="t(descending ? 'support.sortAscending' : 'support.sortDescending')" @click="descending = !descending">
        <ArrowDownWideNarrow v-if="descending"/><ArrowUpNarrowWide v-else/>
      </IconButton>
      <IconButton :label="t('support.sync')" :disabled="busy || !ws.online" @click="reset()"><RefreshCw/></IconButton>
    </div>
    <WorkspaceResults :count="items.length" :total="total" :busy="busy" :error="error" @load="load">
      <div v-for="(row, index) in items" :key="index" class="entry separator flex">
        <div class="grow">
          <strong>{{ row.agent }}</strong>
          <p class="help">{{ [row.name, row.status && presenceLabel[row.status]].filter(Boolean).join(' · ') }}</p>
        </div>
        <CountBadge :count="String(row.count)" :aria-label="t('support.load', { count: row.count })"/>
      </div>
    </WorkspaceResults>
  </div>
</template>

<style scoped>
.entry { padding-bottom: var(--space-12); }
</style>
