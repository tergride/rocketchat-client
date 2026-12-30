<script setup lang="ts">
import { computed, ref } from 'vue'
import { Plus } from '@lucide/vue'
import type { Workspace } from '@/app/sessions/workspace'
import { blankField, fieldKey, type CustomField } from '@/domain/support/contacts'
import type { SupportApi } from '@/domain/support/service'
import { t } from '@/i18n'
import { ActionButton, CheckField, FormActions, Notice, SearchField, SelectField, TextField } from '@/ui/components'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'

const { ws, api } = defineProps<{ ws: Workspace; api: SupportApi }>()
const query = ref('')
const removing = ref(false)
const field = ref<CustomField>()
const creating = ref(false)
const canEdit = computed(() => ws.online && ws.management.allowed('view-livechat-manager'))
const task = useWorkspaceTask(ws)
const { items, total, busy, error, load, reset } = usePagedResults(ws, () => query.value, offset => api.contacts.fields(query.value, offset))
const options = computed(() => (['room', 'visitor'] as const).map(value => ({ value, label: t(value === 'room' ? 'support.case' : 'support.visitor') })))
function select(item?: CustomField) {
  creating.value = !item
  field.value = item ? { ...item } : blankField()
}
function back(reload = false) {
  field.value = undefined
  removing.value = false
  task.error.value = ''
  if (reload) reset()
}
async function submit() {
  const item = field.value
  if (item && canEdit.value && await task.run(() => api.contacts.saveField(item, creating.value))) back(true)
}
</script>

<template>
  <ConfirmOperation v-if="field && removing" :ws="ws" :title="t('common.remove')" :target="field.id" destructive
    :execute="() => api.contacts.removeField(field!.id)" @cancel="removing = false" @done="back(true)"/>
  <form v-else-if="field" class="stack" @submit.prevent="submit">
    <div class="split">
      <TextField v-model="field.id" :label="t('support.key')" :disabled="!creating" required/>
      <TextField v-model="field.label" :label="t('support.label')" required/>
    </div>
    <SelectField v-model="field.scope" :label="t('support.fieldScope')" :options="options"/>
    <TextField v-model="field.regexp" :label="t('support.regex')"/>
    <TextField v-model="field.defaultValue" :label="t('support.default')"/>
    <CheckField v-model="field.visible">{{ t('support.visible') }}</CheckField>
    <CheckField v-model="field.required">{{ t('support.required') }}</CheckField>
    <CheckField v-model="field.searchable">{{ t('support.searchable') }}</CheckField>
    <CheckField v-model="field.public">{{ t('support.public') }}</CheckField>
    <Notice v-if="task.error.value" tone="error">{{ task.error.value }}</Notice>
    <ActionButton v-if="!creating && canEdit" :disabled="task.busy.value" variant="danger" @click="removing = true">{{ t('common.remove') }}</ActionButton>
    <FormActions :disabled="!canEdit || !fieldKey(field.id) || !field.label.trim()" :busy="task.busy.value" submit @cancel="back()">{{ t('common.save') }}</FormActions>
  </form>
  <div v-else class="stack">
    <div class="toolbar">
      <SearchField v-model="query" :label="t('common.search')" :placeholder="t('common.search')" :clear-label="t('common.clear')"/>
      <ActionButton v-if="canEdit" @click="select()"><Plus/>{{ t('admin.add') }}</ActionButton>
    </div>
    <WorkspaceResults :count="items.length" :total="total" :busy="busy" :error="error" @load="load">
      <WorkspaceRow v-for="item in items" :key="item.id" :title="item.label" :subtitle="item.id" :disabled="!canEdit"
        :detail="t(item.scope === 'room' ? 'support.case' : 'support.visitor')" @select="select(item)"/>
    </WorkspaceResults>
  </div>
</template>
