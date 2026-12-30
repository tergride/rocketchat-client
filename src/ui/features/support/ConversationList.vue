<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { Headset, Inbox, RefreshCw } from '@lucide/vue'
import type { Conversation, ConversationOptions, Scope, SupportApi } from '@/domain/support/service'
import type { Workspace } from '@/app/sessions/workspace'
import { t } from '@/i18n'
import { ActionButton, ChoiceGroup, IconButton, Notice, SearchField, Spinner, SwitchField } from '@/ui/components'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import { shortTime } from '@/ui/shared/format'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import type { Department } from '@/domain/support/staff'
import DepartmentFilter from './DepartmentFilter.vue'
import RemoveClosed from './RemoveClosed.vue'
import ConversationFilters from './ConversationFilters.vue'
import ConversationCard from './ConversationCard.vue'

const { ws, api, scope, agent, rid } = defineProps<{ ws: Workspace; api: SupportApi; scope: Scope; agent: boolean; rid: string }>()
const emit = defineEmits<{ opened: [] }>()
const query = ref('')
const mode = ref<'open' | 'closed'>('open')
const selected = shallowRef<Conversation>()
const active = ref<boolean>()
const { run, current, busy, error } = useWorkspaceTask(ws)
const department = shallowRef<Department>()
const clearing = ref(false)
const removed = ref<number>()
const options = ref<ConversationOptions>({})
const expanded = ref(false)
const filter = computed(() => ({
  ...options.value,
  scope, supervise: ws.management.allowed('view-livechat-manager'),
  closed: mode.value === 'closed', query: query.value, department: department.value?.id ?? '',
}))
const canClear = computed(() => scope === 'all' && mode.value === 'closed' && ws.management.allowed('remove-closed-livechat-rooms'))
const list = usePagedResults(ws, () => scope === 'queue' ? [ws.inquiries.state.revision, filter.value] : filter.value,
  offset => api.list(filter.value, offset))


function status(value?: boolean) {
  void run(async () => {
    const available = await api.availability(value)
    if (current()) active.value = available
  })
}

function back(changed = false) {
  selected.value = undefined
  error.value = ''
  if (changed) list.reset()
}

onMounted(() => {
  if (rid) {
    void run(async () => {
      const room = await api.details(rid)
      if (current()) selected.value = room
    }).finally(() => emit('opened'))
  } else if (scope === 'queue' && agent) status()
})
</script>

<template>
  <ConversationCard v-if="selected" :key="selected.rid" :room="selected"
    :ws="ws" :api="api" :agent="agent" @back="back" @closed="selected = $event; list.reset()"/>
  <RemoveClosed v-else-if="clearing && canClear" :ws="ws" :api="api" :initial="department" @cancel="clearing = false"
    @removed="removed = $event; clearing = false; list.reset()"/>
  <Spinner v-else-if="rid && busy"/>
  <div v-show="!selected && !clearing && !(rid && busy)" class="stack">
    <div class="toolbar">
      <div v-if="scope === 'queue'" class="flex">
        <template v-if="agent">
          <SwitchField :model-value="active" :label="t('support.available')" :disabled="active === undefined || busy || !ws.online"
            @update:model-value="status"/>
          <span>{{ t('support.available') }}</span>
        </template>
        <span v-else class="help">{{ t('support.queue') }}</span>
      </div>
      <ChoiceGroup v-else v-model="mode" :label="t('support.rooms')" :options="[
        { id: 'open', label: t('support.open') }, { id: 'closed', label: t('support.closed') },
      ]"/>
      <IconButton :label="t('support.sync')" :disabled="busy || list.busy.value" @click="list.reset(); scope === 'queue' && agent && status()"><RefreshCw/></IconButton>
    </div>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <SearchField v-if="scope !== 'queue'" v-model="query" :label="t('support.search')" :placeholder="t('support.search')" :clear-label="t('common.clear')"/>
    <p v-else-if="agent" class="help">{{ t('support.manual') }}</p>
    <ActionButton v-if="scope !== 'queue'" :aria-expanded="expanded" @click="expanded = !expanded">{{ t('support.roomFilters') }}</ActionButton>
    <ConversationFilters v-if="scope !== 'queue' && (expanded || Object.keys(options).length)" v-show="expanded"
      v-model="options" :ws="ws" :api="api" :closed="mode === 'closed'" :all="scope === 'all'"/>
    <DepartmentFilter v-if="ws.management.allowed('view-livechat-departments')" v-model="department" :ws="ws" :api="api"/>
    <Notice v-if="removed !== undefined" role="status">{{ t('support.clearCount', { count: removed }) }}</Notice>
    <WorkspaceResults :count="list.items.value.length" :total="list.total.value" :busy="list.busy.value" :error="list.error.value" @load="list.load">
      <WorkspaceRow v-for="room in list.items.value" :key="room.rid" :title="room.title" :subtitle="room.preview || room.agentName || room.source"
        :detail="room.time ? shortTime(room.time) : ''" @select="selected = room">
        <template #icon><Inbox v-if="room.inquiry"/><Headset v-else/></template>
        <span class="attention" v-if="room.open && (room.held || room.waiting)">{{ t(room.held ? 'support.onHold' : 'support.waiting') }}</span>
      </WorkspaceRow>
    </WorkspaceResults>
    <ActionButton v-if="canClear" variant="danger" :disabled="!ws.online" @click="clearing = true; removed = undefined">
      {{ t('support.clearClosed') }}
    </ActionButton>
  </div>
</template>

<style scoped>
.attention { color: var(--accent); font-size: var(--text-caption); }
</style>
