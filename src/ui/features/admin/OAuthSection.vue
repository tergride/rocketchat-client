<script setup lang="ts">
import { computed, ref } from 'vue'
import { Copy, Plus } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { Administration } from '@/domain/admin/console'
import type { OAuthApplication } from '@/domain/admin/connections'
import { ActionButton, CheckField, FormActions, Notice, SearchField, TextArea, TextField } from '@/ui/components'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'
import { useClient } from '@/ui/composables/useClient'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'

const { ws, api } = defineProps<{ ws: Workspace; api: Administration }>()
const app = useClient()
const query = ref('')
const form = ref<OAuthApplication>()
const removing = ref(false)
const task = useWorkspaceTask(ws)
const { items, busy, error, load, reset } = usePagedResults(ws, () => '', async () => {
  const values = await api.connections.apps()
  return { items: values, total: values.length }
})
const results = computed(() => items.value.filter(item => item.name.toLowerCase().includes(query.value.toLowerCase().trim())))
const original = computed(() => items.value.find(item => item.id === form.value?.id))
const valid = computed(() => form.value?.name.trim() && form.value.redirect.trim() && ws.online)

function done() {
  form.value = undefined
  removing.value = false
  task.error.value = ''
  reset()
}
async function save() {
  if (!form.value || !valid.value) return
  const next = { ...form.value }
  if (await task.run(() => api.connections.saveApp(next))) done()
}
async function copySecret() {
  const id = form.value?.id
  if (!id) return
  await task.run(async () => {
    const secret = await api.connections.appSecret(id)
    if (!task.current() || form.value?.id !== id) return
    try { await navigator.clipboard.writeText(secret); app.notice('chat.copiedText') }
    catch { app.notice('chat.clipboard') }
  })
}
</script>

<template>
  <ConfirmOperation v-if="form && removing" :ws="ws" :target="original?.name ?? form.name" :title="t('common.remove')" destructive
    :execute="() => api.connections.removeApp(form!.id)" @cancel="removing = false" @done="done"/>
  <form v-else-if="form" class="stack" @submit.prevent="save">
    <TextField v-model="form.name" :label="t('admin.resourceName')" required/>
    <label class="field">{{ t('admin.redirect') }}
      <TextArea v-model="form.redirect" :label="t('admin.redirect')" :rows="3" spellcheck="false" required/>
    </label>
    <CheckField v-model="form.active">{{ t('admin.allowOAuth') }}</CheckField>
    <template v-if="form.id">
      <TextField v-model="form.clientId" :label="t('admin.clientId')" readonly spellcheck="false"/>
      <div class="toolbar">
        <ActionButton :disabled="task.busy.value" @click="copySecret"><Copy/>{{ t('admin.copySecret') }}</ActionButton>
        <ActionButton :disabled="task.busy.value || !ws.online" variant="danger" @click="removing = true">{{ t('common.remove') }}</ActionButton>
      </div>
    </template>
    <Notice v-if="task.error.value" tone="error">{{ task.error.value }}</Notice>
    <FormActions :disabled="!valid" :busy="task.busy.value" submit @cancel="form = undefined; task.error.value = ''">{{ t('common.save') }}</FormActions>
  </form>
  <div v-else class="stack">
    <div class="toolbar">
      <SearchField v-model="query" :label="t('admin.resourceName')" :placeholder="t('admin.resourceName')" :clear-label="t('common.clear')"/>
      <ActionButton :disabled="!ws.online" @click="form = { id: '', name: '', clientId: '', redirect: '', active: false }"><Plus/>{{ t('admin.add') }}</ActionButton>
    </div>
    <WorkspaceResults :count="results.length" :total="results.length" :busy="busy" :error="error" @load="load">
      <WorkspaceRow v-for="item in results" :key="item.id" :title="item.name" :subtitle="item.redirect" :detail="t(item.active ? 'admin.enabled' : 'admin.disabled')"
        @select="form = { ...item }"/>
    </WorkspaceResults>
  </div>
</template>
