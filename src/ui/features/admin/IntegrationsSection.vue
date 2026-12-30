<script setup lang="ts">
import { ref } from 'vue'
import { ArrowDownLeft, ArrowUpRight } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { Administration } from '@/domain/admin/console'
import { newHook, type Hook, type HookKind } from '@/domain/admin/hooks'
import { ActionButton, Notice, SearchField } from '@/ui/components'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import HookEditor from './HookEditor.vue'

const { ws, api } = defineProps<{ ws: Workspace; api: Administration }>()
const query = ref('')
const form = ref<Hook>()
const task = useWorkspaceTask(ws)
const can = (kind: HookKind) => ws.management.allowed('manage-' + kind + '-integrations') || ws.management.allowed('manage-own-' + kind + '-integrations')
const { items, total, busy, error, load, reset } = usePagedResults(ws, () => query.value, offset => api.hooks.list(query.value, offset))

function open(id: string) {
  void task.run(async () => {
    const item = await api.hooks.get(id)
    if (task.current() && can(item.kind)) form.value = item
  })
}
function close(refresh = false) {
  form.value = undefined
  task.error.value = ''
  if (refresh) reset()
}
</script>

<template>
  <HookEditor v-if="form" :ws="ws" :api="api.hooks" :initial="form" @back="close()" @done="close(true)"/>
  <div v-else class="stack">
    <SearchField v-model="query" :label="t('admin.resourceName')" :placeholder="t('admin.resourceName')" :clear-label="t('common.clear')"/>
    <div class="toolbar">
      <ActionButton v-if="can('incoming')" :disabled="task.busy.value || !ws.online" @click="form = newHook('incoming', ws.management.allowed('message-impersonate') ? ws.user.username : '')">
        <ArrowDownLeft/>{{ t('admin.incomingHook') }}
      </ActionButton>
      <ActionButton v-if="can('outgoing')" :disabled="task.busy.value || !ws.online" @click="form = newHook('outgoing', ws.user.username)">
        <ArrowUpRight/>{{ t('admin.outgoingHook') }}
      </ActionButton>
    </div>
    <Notice v-if="task.error.value" tone="error">{{ task.error.value }}</Notice>
    <WorkspaceResults :count="items.length" :total="total" :busy="busy || task.busy.value" :error="error" @load="load">
      <WorkspaceRow v-for="item in items" :key="item.id" :title="item.name" :subtitle="'@' + item.username"
        :detail="t(item.enabled ? 'admin.enabled' : 'admin.disabled')" :disabled="task.busy.value || !can(item.kind)" @select="open(item.id)">
        <template #icon><ArrowDownLeft v-if="item.kind === 'incoming'"/><ArrowUpRight v-else/></template>
      </WorkspaceRow>
    </WorkspaceResults>
  </div>
</template>
