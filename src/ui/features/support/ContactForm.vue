<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { contactDetails, type Contact, type CustomField } from '@/domain/support/contacts'
import type { SupportApi } from '@/domain/support/service'
import { ClientError } from '@/domain/errors'
import { ActionButton, FormActions, Notice, SearchField, Spinner, TextField } from '@/ui/components'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import ExtraFields from './ExtraFields.vue'

const { ws, api, item } = defineProps<{ ws: Workspace; api: SupportApi; item: Contact }>()
const emit = defineEmits<{ done: []; cancel: [] }>()
const { run, current, busy, error } = useWorkspaceTask(ws)
const data = ref({ ...item, fields: { ...item.fields } })
const definitions = shallowRef<CustomField[]>()
const emails = ref(item.emails.join(', '))
const phones = ref(item.phones.join(', '))
const picking = ref(false)
const query = ref('')
const list = usePagedResults(ws, () => [picking.value, query.value], offset => picking.value
  ? api.staff.members('agent', query.value, offset) : Promise.resolve({ items: [], total: 0 }))

function prepare() {
  void run(async () => {
    const fields = await api.contacts.form('visitor')
    if (!current()) return
    definitions.value = fields
    for (const field of fields) if (field.defaultValue) data.value.fields[field.id] ??= field.defaultValue
  })
}
onMounted(prepare)
const editable = () => ws.management.allowed(item.id ? 'update-livechat-contact' : 'create-livechat-contact')
async function save() {
  if (!definitions.value || !ws.online || !editable()) return
  const saved = await run(async () => {
    const details = contactDetails(emails.value, phones.value)
    const changes = { ...data.value, ...details, fields: { ...data.value.fields } }
    await api.contacts.checkDetails(details, item)
    if (!current()) return
    if (!ws.online) throw new ClientError('offline')
    if (!editable()) throw new ClientError('denied')
    await api.contacts.save(changes)
  })
  if (saved) emit('done')
}
</script>

<template>
  <div v-if="picking" class="stack">
    <ActionButton variant="link" class="back" @click="picking = false">{{ t('common.back') }}</ActionButton>
    <SearchField v-model="query" :label="t('admin.findUser')" :clear-label="t('common.clear')" :placeholder="t('admin.findUser')"/>
    <WorkspaceResults :count="list.items.value.length" :total="list.total.value" :busy="list.busy.value" :error="list.error.value" @load="list.load">
      <WorkspaceRow v-for="row in list.items.value" :key="row.id" :title="row.name" :subtitle="row.username"
        @select="data.manager = row.id; data.managerName = row.name; picking = false"/>
    </WorkspaceResults>
  </div>
  <form v-else class="stack" :inert="busy && !!definitions" @submit.prevent="save">
    <TextField v-model="data.name" :label="t('support.name')" required/>
    <TextField v-model="emails" :label="t('support.emails')" inputmode="email"/>
    <TextField v-model="phones" :label="t('support.phones')" inputmode="tel"/>
    <template v-if="definitions">
      <ExtraFields v-model="data.fields" :definitions="definitions"/>
      <ActionButton v-if="ws.management.allowed('edit-omnichannel-contact') || ws.management.allowed('transfer-livechat-guest')" @click="picking = true">
        {{ t('support.owner') }} · {{ data.managerName || t('common.search') }}
      </ActionButton>
    </template>
    <Spinner v-else-if="busy"/>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <ActionButton v-if="error && !definitions" @click="prepare">{{ t('common.retry') }}</ActionButton>
    <FormActions submit :disabled="!definitions || !data.name.trim() || !ws.online || !editable()" :busy="busy" @cancel="emit('cancel')">{{ t('common.save') }}</FormActions>
  </form>
</template>
