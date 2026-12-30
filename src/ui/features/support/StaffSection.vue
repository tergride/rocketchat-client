<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { UserPlus } from '@lucide/vue'
import type { Workspace } from '@/app/sessions/workspace'
import type { SupportApi } from '@/domain/support/service'
import type { StaffMember, StaffRole } from '@/domain/support/staff'
import { t } from '@/i18n'
import { ActionButton, ChoiceGroup, FormActions, Notice, SearchField, TextField } from '@/ui/components'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'

const { ws, api } = defineProps<{ ws: Workspace; api: SupportApi }>()
const service = api.staff
const role = ref<StaffRole>('agent')
const adding = ref(false)
const username = ref('')
const query = ref('')
const selected = shallowRef<StaffMember>()
const removing = ref(false)
const canEdit = computed(() => ws.online && ws.management.allowed(role.value === 'manager' ? 'manage-livechat-managers' : 'manage-livechat-agents'))
const { busy, run, error } = useWorkspaceTask(ws)
const list = usePagedResults(ws, () => [query.value, role.value], offset => service.members(role.value, query.value, offset))
function back(changed = false) {
  removing.value = adding.value = false
  error.value = username.value = ''
  selected.value = undefined
  if (changed) list.reset()
}
async function submit() {
  const agent = selected.value
  if (!canEdit.value) return
  const ok = await run(() => agent ? service.availability(agent.id, !agent.available) : service.add(role.value, username.value))
  if (ok) back(true)
}
</script>

<template>
  <ConfirmOperation v-if="selected && removing" :ws="ws" :title="t('support.withdraw')" :target="selected.username"
    :description="t('support.withdrawHint')" :execute="() => service.remove(role, selected!.id)" @cancel="removing = false" @done="back(true)"/>
  <form v-else-if="selected || adding" class="stack" @submit.prevent="submit">
    <template v-if="selected">
      <h3>{{ selected.name }}</h3>
      <p class="help">@{{ selected.username }} · {{ t(role === 'agent' ? 'support.agent' : 'support.manager') }}</p>
      <ActionButton v-if="canEdit" :disabled="busy || selected.id === ws.user.id" variant="danger" @click="removing = true">{{ t('support.withdraw') }}</ActionButton>
    </template>
    <template v-else>
      <h3>{{ t(role === 'agent' ? 'support.addAgent' : 'support.addManager') }}</h3>
      <TextField v-model="username" :label="t('admin.username')" autocomplete="off" required/>
    </template>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <FormActions v-if="canEdit && (!selected || role === 'agent')" :busy="busy" submit :disabled="!selected && !username.trim()" @cancel="back()">
      {{ t(!selected ? 'admin.add' : selected.available ? 'support.pause' : 'support.resume') }}
    </FormActions>
    <ActionButton v-else @click="back()">{{ t('admin.back') }}</ActionButton>
  </form>
  <div v-else class="stack">
    <ChoiceGroup v-if="ws.management.allowed('view-livechat-manager')" v-model="role" :label="t('support.staff')" :options="[
      { id: 'agent', label: t('support.team') }, { id: 'manager', label: t('support.managers') },
    ]"/>
    <div class="toolbar">
      <SearchField v-model="query" :label="t('admin.findUser')" :clear-label="t('common.clear')" :placeholder="t('admin.findUser')"/>
      <ActionButton v-if="canEdit" @click="adding = true"><UserPlus/>{{ t('admin.add') }}</ActionButton>
    </div>
    <WorkspaceResults :count="list.items.value.length" :total="list.total.value" :busy="list.busy.value" :error="list.error.value" @load="list.load">
      <WorkspaceRow v-for="person in list.items.value" :key="person.id" :title="person.name" :subtitle="'@' + person.username"
        :detail="role === 'agent' ? t(person.available ? 'support.receiving' : 'support.away') : ''" @select="selected = person"/>
    </WorkspaceResults>
  </div>
</template>
