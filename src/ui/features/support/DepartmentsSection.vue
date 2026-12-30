<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { ArrowLeft, Plus, Users } from '@lucide/vue'
import type { Workspace } from '@/app/sessions/workspace'
import type { SupportApi } from '@/domain/support/service'
import { newDepartment, type Department } from '@/domain/support/staff'
import { t } from '@/i18n'
import { ActionButton, ChoiceGroup, Notice, SearchField } from '@/ui/components'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'
import DepartmentMembers from './DepartmentMembers.vue'
import DepartmentForm from './DepartmentForm.vue'

const { ws, api } = defineProps<{ ws: Workspace; api: SupportApi }>()
const service = api.staff
const mode = ref<'active' | 'archive'>('active')
const query = ref('')
const selected = shallowRef<Department>()
const state = ref<'view' | 'edit' | 'members' | 'archive' | 'restore' | 'remove'>('view')
const managing = computed(() => ws.management.allowed('manage-livechat-departments') && ws.online)
const canCreate = ref(false)
const { busy, current, error, run } = useWorkspaceTask(ws)
const list = usePagedResults(ws, () => [mode.value, query.value], offset => service.departments(mode.value === 'archive', query.value, offset))
function availability() {
  if (managing.value) void service.canCreate().then(value => { if (current()) canCreate.value = value }).catch(() => undefined)
}
onMounted(availability)
function back(changed = false) {
  state.value = 'view'
  selected.value = undefined
  error.value = ''
  if (changed) { list.reset(); availability() }
}
function select(item: Department) {
  void run(async () => {
    const data = mode.value === 'archive' ? item : await service.department(item.id)
    if (current()) selected.value = data
  })
}
async function confirm() {
  if (!selected.value) return
  const id = selected.value.id
  if (state.value === 'remove') await service.delete(id)
  else await service.archive(id, state.value === 'archive')
}
</script>

<template>
  <div v-if="selected" class="stack">
    <ActionButton variant="link" class="back" @click="back()"><ArrowLeft class="sm"/>{{ t('admin.back') }}</ActionButton>
    <DepartmentForm v-if="state === 'edit' && managing" :ws="ws" :api="api" :department="selected" @cancel="selected.id ? state = 'view' : back()" @done="back(true)"/>
    <DepartmentMembers v-else-if="state === 'members'" :ws="ws" :service="service" :department="selected"/>
    <template v-else-if="state === 'view' || state === 'edit'">
      <div>
        <h3>{{ selected.name }}</h3>
        <p>{{ selected.email }}</p>
        <p v-if="selected.description">{{ selected.description }}</p>
        <p class="help">{{ selected.id }}</p>
      </div>
      <div class="split">
        <ActionButton v-if="mode === 'active'" @click="state = 'members'"><Users/>{{ t('support.team') }}</ActionButton>
        <ActionButton v-if="managing && mode === 'active'" variant="primary" @click="state = 'edit'">{{ t('common.edit') }}</ActionButton>
        <ActionButton v-if="managing" @click="state = mode === 'active' ? 'archive' : 'restore'">{{ t(mode === 'active' ? 'support.archive' : 'support.restore') }}</ActionButton>
        <ActionButton v-if="ws.server.departmentRemoval && (managing || ws.management.allowed('remove-livechat-department'))"
          variant="danger" :disabled="!ws.online" @click="state = 'remove'">{{ t('common.remove') }}</ActionButton>
      </div>
    </template>
    <ConfirmOperation v-else :ws="ws" :title="t(state === 'remove' ? 'common.remove' : state === 'archive' ? 'support.archive' : 'support.restore')"
      :target="selected.name" :destructive="state === 'remove'" :type-name="state === 'remove'" :execute="confirm" @cancel="state = 'view'" @done="back(true)"/>
  </div>
  <div v-else class="stack">
    <ChoiceGroup v-model="mode" :label="t('support.departments')" :options="[
      { id: 'active', label: t('support.departments') }, { id: 'archive', label: t('support.archived') },
    ]"/>
    <div class="toolbar">
      <SearchField v-model="query" :label="t('common.search')" :placeholder="t('common.search')" :clear-label="t('common.clear')"/>
      <ActionButton v-if="managing && mode === 'active'" :disabled="!canCreate" @click="selected = newDepartment(); state = 'edit'"><Plus/>{{ t('admin.add') }}</ActionButton>
    </div>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <WorkspaceResults :count="list.items.value.length" :total="list.total.value" :busy="list.busy.value || busy" :error="list.error.value" @load="list.load">
      <WorkspaceRow v-for="row in list.items.value" :key="row.id" :title="row.name" :subtitle="row.description || row.email"
        :detail="t(row.enabled ? 'admin.enabled' : 'admin.disabled')" @select="select(row)"/>
    </WorkspaceResults>
  </div>
</template>
