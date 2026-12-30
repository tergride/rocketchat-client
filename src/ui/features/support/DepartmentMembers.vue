<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import type { Workspace } from '@/app/sessions/workspace'
import type { Department, StaffApi, StaffMember } from '@/domain/support/staff'
import { t } from '@/i18n'
import { ActionButton, SearchField } from '@/ui/components'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'

const { ws, service, department } = defineProps<{ ws: Workspace; service: StaffApi; department: Department }>()
const member = shallowRef<StaffMember>()
const adding = ref(false)
const query = ref('')
const canEdit = computed(() => ws.management.allowed('add-livechat-department-agents') || ws.management.allowed('manage-livechat-departments'))
watch(canEdit, allowed => {
  if (allowed) return
  member.value = undefined
  adding.value = false
  query.value = ''
})
const { items, total, busy, error, load, reset } = usePagedResults(ws, () => [query.value, adding.value], offset => adding.value
  ? service.members('agent', query.value, offset) : service.assignments(department.id, offset))
function changed() {
  member.value = undefined
  if (adding.value) { query.value = ''; adding.value = false }
  else reset()
}
</script>

<template>
  <ConfirmOperation v-if="member && canEdit" :ws="ws" :title="t(adding ? 'support.assign' : 'support.unassign')" :target="member.username"
    :description="department.name" :execute="() => service.assign(department.id, member!, adding)" @done="changed" @cancel="member = undefined"/>
  <template v-else>
    <div class="toolbar">
      <h4>{{ department.name }}</h4>
      <ActionButton v-if="canEdit" @click="adding = !adding">{{ t(adding ? 'common.cancel' : 'support.assign') }}</ActionButton>
    </div>
    <SearchField v-if="adding" v-model="query" :label="t('admin.findUser')" :clear-label="t('common.clear')" :placeholder="t('admin.findUser')"/>
    <WorkspaceResults :count="items.length" :total="total" :busy="busy" :error="error" @load="load">
      <WorkspaceRow v-for="person in items" :key="person.id" :title="person.name" :subtitle="'@' + person.username"
        :disabled="!canEdit" :detail="canEdit ? t(adding ? 'admin.add' : 'support.unassign') : ''" @select="member = person"/>
    </WorkspaceResults>
  </template>
</template>
