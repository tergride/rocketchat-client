<script setup lang="ts">
import { computed, ref } from 'vue'
import { Plus } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { Administration } from '@/domain/admin/console'
import type { Preset } from '@/domain/admin/statuses'
import { ActionButton, FormActions, Notice, SearchField, SelectField, TextField } from '@/ui/components'
import { presenceLabel } from '@/ui/shared/format'
import PresenceService from './PresenceService.vue'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'

const { ws, api } = defineProps<{ ws: Workspace; api: Administration }>()
const query = ref('')
const form = ref<Preset>()
const removing = ref(false)
const task = useWorkspaceTask(ws)
const choices = computed(() => (['online', 'busy', 'away', 'offline'] as const).map(value => ({ value, label: presenceLabel.value[value] })))
const { items, total, busy, error, load, reset } = usePagedResults(ws, () => query.value, offset => api.statuses.list(query.value, offset))
function done() {
  form.value = undefined
  removing.value = false
  task.error.value = ''
  reset()
}
async function save() {
  if (!form.value || !form.value.name.trim() || !ws.online) return
  const next = { ...form.value }
  if (await task.run(() => api.statuses.save(next))) done()
}
</script>

<template>
  <ConfirmOperation v-if="form && removing" :ws="ws" :target="form.name" :title="t('common.remove')" destructive
    :execute="() => api.statuses.remove(form!.id)" @cancel="removing = false" @done="done"/>
  <form v-else-if="form" class="stack" @submit.prevent="save">
    <TextField v-model="form.name" :label="t('accounts.statusText')" required/>
    <SelectField v-model="form.status" :label="t('accounts.availability')" :options="choices"/>
    <Notice v-if="task.error.value" tone="error">{{ task.error.value }}</Notice>
    <ActionButton v-if="form.id" :disabled="task.busy.value || !ws.online" variant="danger" @click="removing = true">{{ t('common.remove') }}</ActionButton>
    <FormActions :disabled="!form.name.trim() || !ws.online" :busy="task.busy.value" submit @cancel="form = undefined; task.error.value = ''">{{ t('common.save') }}</FormActions>
  </form>
  <div v-else class="stack">
    <PresenceService :ws="ws" :api="api"/>
    <div class="toolbar">
      <SearchField v-model="query" :label="t('accounts.statusText')" :placeholder="t('accounts.statusText')" :clear-label="t('common.clear')"/>
      <ActionButton :disabled="!ws.online" @click="form = { id: '', name: '', status: 'online' }"><Plus/>{{ t('admin.add') }}</ActionButton>
    </div>
    <WorkspaceResults :count="items.length" :total="total" :busy="busy" :error="error" @load="load">
      <WorkspaceRow v-for="item in items" :key="item.id" :title="item.name" :detail="presenceLabel[item.status]" :disabled="!ws.online" @select="form = { ...item }"/>
    </WorkspaceResults>
  </div>
</template>
