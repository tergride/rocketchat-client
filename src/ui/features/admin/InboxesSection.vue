<script setup lang="ts">
import { computed, ref } from 'vue'
import { MailCheck, Plus } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { Administration } from '@/domain/admin/console'
import { newInbox, sameDestination, type Inbox } from '@/domain/admin/connections'
import { ActionButton, CheckField, FormActions, Notice, NumberField, TextField } from '@/ui/components'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'

const { ws, api } = defineProps<{ ws: Workspace; api: Administration }>()
const form = ref<Inbox>()
const action = ref<'test' | 'remove'>()
const note = ref('')
const task = useWorkspaceTask(ws)
const links = ['smtp', 'imap'] as const
const { items, total, busy, error, load, reset } = usePagedResults(ws, () => '', offset => api.connections.inboxes(offset))
const original = computed(() => items.value.find(row => row.id === form.value?.id))
const valid = computed(() => {
  const box = form.value
  return box?.name.trim() && box.email.trim() && ws.online && links.every(key => {
    const link = box[key]
    return link.server.trim() && link.port > 0 && link.port <= 65535 && (link.password || !original.value || sameDestination(link, original.value[key]))
  })
})

function edit(item: Inbox) {
  note.value = ''
  form.value = { ...item, smtp: { ...item.smtp }, imap: { ...item.imap } }
}
function done() {
  note.value = action.value === 'test' ? t('admin.sentTest') : t('admin.done')
  form.value = undefined
  action.value = undefined
  task.error.value = ''
  reset()
}
async function save() {
  if (!form.value || !valid.value) return
  const next = { ...form.value, smtp: { ...form.value.smtp }, imap: { ...form.value.imap } }
  if (await task.run(() => api.connections.saveInbox(next))) done()
}
</script>

<template>
  <ConfirmOperation v-if="original && action" :ws="ws" :target="original.email" :title="t(action === 'test' ? 'admin.mailTest' : 'common.remove')"
    :destructive="action === 'remove'" :description="action === 'test' ? t('admin.inboxTest') : undefined"
    :execute="() => action === 'test' ? api.connections.testInbox(original!.id) : api.connections.removeInbox(original!.id)"
    @cancel="action = undefined" @done="done"/>
  <form v-else-if="form" class="stack" @submit.prevent="save">
    <div class="split">
      <TextField v-model="form.name" :label="t('admin.resourceName')" required/>
      <TextField v-model="form.email" :label="t('accounts.email')" type="email" required/>
    </div>
    <TextField v-model="form.description" :label="t('rooms.description')"/>
    <div class="split">
      <TextField v-model="form.senderInfo" :label="t('admin.senderInfo')"/>
      <TextField v-model="form.department" :label="t('admin.department')"/>
    </div>
    <CheckField v-model="form.active">{{ t('admin.connectMailbox') }}</CheckField>
    <p v-if="form.id" class="help">{{ t('admin.passwordHint') }}</p>
    <section v-for="key in links" :key="key" class="stack separator" :aria-label="key.toUpperCase()">
      <h4>{{ key.toUpperCase() }}</h4>
      <div class="split">
        <TextField v-model="form[key].server" :label="t('accounts.address')" required/>
        <label class="field">{{ t('admin.port') }}<NumberField v-model="form[key].port" :label="t('admin.port')" :min="1" :max="65535"/></label>
        <TextField v-model="form[key].username" :label="t('admin.username')" autocomplete="off"/>
        <TextField v-model="form[key].password" :label="t('accounts.password')" type="password" autocomplete="new-password"/>
      </div>
      <CheckField v-model="form[key].secure">{{ t('admin.secureMail') }}</CheckField>
      <label v-if="key === 'imap'" class="field">{{ t('admin.retries') }}<NumberField v-model="form.retries" :label="t('admin.retries')"/></label>
      <Notice v-if="original && !form[key].password && !sameDestination(form[key], original[key])" tone="warning">{{ t('admin.reenter') }}</Notice>
    </section>
    <Notice v-if="task.error.value" tone="error">{{ task.error.value }}</Notice>
    <div v-if="original" class="toolbar">
      <ActionButton :disabled="task.busy.value || !ws.online" @click="action = 'test'"><MailCheck/>{{ t('admin.mailTest') }}</ActionButton>
      <ActionButton :disabled="task.busy.value || !ws.online" variant="danger" @click="action = 'remove'">{{ t('common.remove') }}</ActionButton>
    </div>
    <FormActions :disabled="!valid" :busy="task.busy.value" submit @cancel="form = undefined; task.error.value = ''">{{ t('common.save') }}</FormActions>
  </form>
  <div v-else class="stack">
    <Notice v-if="note" role="status">{{ note }}</Notice>
    <div class="toolbar">
      <ActionButton :disabled="!ws.online" @click="edit(newInbox())"><Plus/>{{ t('admin.add') }}</ActionButton>
    </div>
    <WorkspaceResults :count="items.length" :total="total" :busy="busy" :error="error" @load="load">
      <WorkspaceRow v-for="item in items" :key="item.id" :title="item.name" :subtitle="item.email" :detail="t(item.active ? 'admin.enabled' : 'admin.disabled')"
        @select="edit(item)"/>
    </WorkspaceResults>
  </div>
</template>
