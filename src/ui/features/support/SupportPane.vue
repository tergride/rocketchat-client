<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref, shallowRef, watch } from 'vue'
import { Settings2, Headset, Inbox, MessagesSquare, Paintbrush, CodeXml, Webhook, ChartColumn, Gauge, Workflow, Clock, ContactRound, ListChecks, Network, Users } from '@lucide/vue'
import type { Scope, SupportApi } from '@/domain/support/service'
import type { Workspace } from '@/app/sessions/workspace'
import { t } from '@/i18n'
import { ActionButton, Notice, Spinner } from '@/ui/components'
import WorkspaceSections from '@/ui/shared/WorkspaceSections.vue'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import ConversationList from './ConversationList.vue'

const { ws, rid } = defineProps<{ ws: Workspace; rid: string }>()
const { error, busy, current, run } = useWorkspaceTask(ws)
const api = shallowRef<SupportApi>()
const allowed = (permission: string) => ws.management.allowed(permission)
const agent = computed(() => !!ws.user.roles?.includes('livechat-agent'))
const panels = {
  contacts: { icon: ContactRound, view: defineAsyncComponent(() => import('./ContactsSection.vue')) },
  workload: { icon: Gauge, view: defineAsyncComponent(() => import('./WorkloadSection.vue')) },
  dashboard: { icon: ChartColumn, view: defineAsyncComponent(() => import('./ReportsSection.vue')) },
  staff: { icon: Users, view: defineAsyncComponent(() => import('./StaffSection.vue')) },
  departments: { icon: Network, view: defineAsyncComponent(() => import('./DepartmentsSection.vue')) },
  hours: { icon: Clock, view: defineAsyncComponent(() => import('./HoursSection.vue')) },
  triggers: { icon: Workflow, view: defineAsyncComponent(() => import('./TriggersSection.vue')) },
  fields: { icon: ListChecks, view: defineAsyncComponent(() => import('./FieldsSection.vue')) },
  appearance: { icon: Paintbrush, view: defineAsyncComponent(() => import('./AppearanceSection.vue')) },
  installation: { icon: CodeXml, view: defineAsyncComponent(() => import('./InstallationSection.vue')) },
  webhooks: { icon: Webhook, view: defineAsyncComponent(() => import('./WebhooksSection.vue')) },
  preferences: { icon: Settings2, view: defineAsyncComponent(() => import('./OperatorPreferences.vue')) },
}
type Section = Scope | keyof typeof panels
const icons = { queue: Inbox, mine: Headset, all: MessagesSquare }
const options = computed(() => {
  const keys: Scope[] = []
  if (allowed('view-l-room')) {
    if (agent.value || allowed('view-livechat-manager')) keys.push('queue')
    keys.push('mine')
    if (allowed('view-livechat-rooms')) keys.push('all')
  }
  return [
    ...keys.map(id => ({ id, label: t(`support.${id}`), icon: icons[id] })),
    ...ws.supportSections.map(id => ({ id, label: t(`support.${id}`), icon: panels[id].icon })),
  ]
})
const selected = ref<Section>(rid && allowed('view-l-room') ? 'mine' : options.value[0]?.id ?? 'mine')
const initial = ref(rid)
watch(options, value => {
  if (value[0] && !value.some(item => item.id === selected.value)) {
    initial.value = ''
    selected.value = value[0].id
  }
})
function load() {
  void run(async () => {
    const client = await ws.client.support?.()
    if (current()) api.value = client
  })
}
onMounted(load)
</script>

<template>
  <div v-if="busy || error || !options.length || !api" class="loading stack">
    <Spinner v-if="busy"/>
    <template v-else-if="error">
      <Notice tone="error">{{ error }}</Notice>
      <ActionButton @click="load">{{ t('common.retry') }}</ActionButton>
    </template>
    <Notice v-else>{{ t('admin.noAccess') }}</Notice>
  </div>
  <WorkspaceSections v-else v-model="selected" :title="t('admin.sections')" :sections="options" :server="ws.server.url"
    :read-only="ws.server.readOnly" @update:model-value="initial = ''">
    <ConversationList v-if="selected === 'queue' || selected === 'mine' || selected === 'all'" :key="selected" :ws="ws" :api="api" :scope="selected" :agent="agent" :rid="initial" @opened="initial = ''"/>
    <component v-else :is="panels[selected].view" :key="selected" :ws="ws" :api="api"/>
  </WorkspaceSections>
</template>

<style scoped>
.loading { padding: var(--dialog-gutter); }
</style>
