<script setup lang="ts">
import { ref } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { Administration } from '@/domain/admin/console'
import type { Visibility } from '@/domain/admin/statuses'
import { CheckField, FormActions, Notice, SearchField, TextField } from '@/ui/components'
import VerificationField from '@/ui/shared/VerificationField.vue'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import { useChallenge } from '@/ui/composables/useChallenge'
import { usePagedResults } from '@/ui/composables/usePagedResults'

const { ws, api } = defineProps<{ ws: Workspace; api: Administration }>()
const query = ref('')
const draft = ref<Visibility>()
const hidden = ref('')
const original = ref('')
const { method, code, error: issue, busy: saving, ready, clear, run } = useChallenge(ws)
const { items, total, busy, error, load, reset } = usePagedResults(ws, () => query.value, offset => api.statuses.users(query.value, offset))

function open(item: Visibility) {
  draft.value = { ...item }
  original.value = item.message
  hidden.value = item.hidden.join(', ')
  clear()
}
function save() {
  const item = draft.value
  if (!item || !ws.online || item.id === ws.user.id || !ready.value) return
  const hiddenFrom = Array.from(new Set(hidden.value.split(',').map(name => name.trim().replace(/^@/, '')).filter(Boolean)))
  const data = { ...item, hidden: hiddenFrom }
  void run(async proof => {
    await api.statuses.visibility(data, original.value !== data.message, proof)
    if (!ws.closedSession) {
      draft.value = undefined
      reset()
    }
  })
}
</script>

<template>
  <form v-if="draft" class="stack" @submit.prevent="save">
    <h4>{{ draft.name }} · @{{ draft.username }}</h4>
    <CheckField v-model="draft.enabled">{{ t('admin.presenceEnabled') }}</CheckField>
    <TextField v-model="draft.message" :label="t('accounts.statusText')" :disabled="!draft.enabled"/>
    <TextField v-model="hidden" :label="t('accounts.hiddenFrom')" :hint="t('admin.hideFromHint')" :disabled="!draft.enabled"/>
    <VerificationField v-if="method" :ws="ws" :method="method" v-model="code"/>
    <Notice v-if="issue" tone="error">{{ issue }}</Notice>
    <FormActions :disabled="!ready || !ws.online" :busy="saving" submit @cancel="draft = undefined; code = ''">
      {{ t('common.save') }}
    </FormActions>
  </form>
  <div v-else class="stack">
    <SearchField v-model="query" :label="t('admin.username')" :placeholder="t('admin.username')" :clear-label="t('common.clear')"/>
    <WorkspaceResults :count="items.length" :total="total" :busy="busy" :error="error" @load="load">
      <WorkspaceRow v-for="item in items" :key="item.id" :title="item.name || item.username" :subtitle="'@' + item.username"
        :detail="t(!item.enabled ? 'admin.disabled' : item.hidden.length ? 'admin.presenceLimited' : 'admin.enabled')"
        :disabled="!ws.online || item.id === ws.user.id" @select="open(item)"/>
    </WorkspaceResults>
  </div>
</template>
