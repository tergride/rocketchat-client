<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { X } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { CustomField } from '@/domain/support/contacts'
import type { ConversationOptions, Destination, SupportApi } from '@/domain/support/service'
import { ActionButton, IconButton, Notice, SearchField, TextField } from '@/ui/components'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'

const { ws, api, closed, all } = defineProps<{ ws: Workspace; api: SupportApi; closed: boolean; all: boolean }>()
const filters = defineModel<ConversationOptions>({ required: true })
const search = ref('')
const periods = ref([{ from: '', to: '' }, { from: '', to: '' }])
const selected = ref<Destination[]>([])
const definitions = ref<CustomField[]>([])
const values = ref<Record<string, string>>({})
const agents = computed(() => all && ws.management.allowed('view-livechat-rooms') &&
  (ws.management.allowed('transfer-livechat-guest') || ws.management.allowed('edit-omnichannel-contact')))
const { run, current, error } = useWorkspaceTask(ws)
const list = usePagedResults(ws, () => [agents.value, search.value], async offset =>
  agents.value && search.value.trim() ? api.destinations(false, search.value, offset) : { items: [], total: 0 })

onMounted(() => {
  if (ws.management.allowed('view-livechat-room-customfields')) void run(async () => {
    const fields = await api.contacts.form('room')
    if (current()) definitions.value = fields
  })
})

function range(index: number) {
  const item = periods.value[index]
  if (!item || (!item.from && !item.to)) return
  return {
    start: item.from ? new Date(item.from + 'T00:00:00').toISOString() : undefined,
    end: item.to ? new Date(item.to + 'T23:59:59.999').toISOString() : undefined,
  }
}
function apply() {
  const fields = Object.entries(values.value).filter(([, value]) => value.trim())
  filters.value = {
    createdAt: range(0), closedAt: closed ? range(1) : undefined,
    agents: agents.value && selected.value.length ? selected.value.map(item => item.id) : undefined,
    customFields: fields.length ? Object.fromEntries(fields) : undefined,
  }
}
function clear() {
  search.value = ''
  for (const item of periods.value) item.from = item.to = ''
  values.value = {}
  selected.value = []
  filters.value = {}
}
</script>

<template>
  <form class="stack" @submit.prevent="apply">
    <template v-for="(item, index) in periods.slice(0, closed ? 2 : 1)" :key="index">
      <strong>{{ t(index ? 'support.closedRange' : 'support.createdRange') }}</strong>
      <div class="flex wrap">
        <TextField v-model="item.from" type="date" :label="t('rooms.fromDay')" :max="item.to || undefined"/>
        <TextField v-model="item.to" type="date" :label="t('rooms.toDay')" :min="item.from || undefined"/>
      </div>
    </template>
    <template v-if="agents">
      <div v-for="(row, index) in selected" :key="row.id" class="toolbar">
        <bdi>{{ row.name }}</bdi>
        <IconButton :label="t('common.clear') + ' ' + row.name" @click="selected.splice(index, 1)"><X/></IconButton>
      </div>
      <SearchField v-model="search" :label="t('support.agent')" :placeholder="t('support.agent')" :clear-label="t('common.clear')"/>
      <WorkspaceResults v-if="search.trim()" :count="list.items.value.length" :total="list.total.value" :busy="list.busy.value"
        :error="list.error.value" @load="list.load">
        <WorkspaceRow v-for="row in list.items.value" :key="row.id" :title="row.name" :subtitle="row.username"
          :disabled="selected.some(agent => agent.id === row.id)" @select="selected.push(row); search = ''"/>
      </WorkspaceResults>
    </template>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <TextField v-for="field in definitions" :key="field.id" :model-value="values[field.id] ?? ''"
      @update:model-value="values[field.id] = $event" :label="field.label"/>
    <div class="flex wrap">
      <ActionButton type="submit">{{ t('rooms.applyFilters') }}</ActionButton>
      <ActionButton @click="clear">{{ t('rooms.resetFilters') }}</ActionButton>
    </div>
  </form>
</template>
