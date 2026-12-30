<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { ArrowLeft } from '@lucide/vue'
import type { Workspace } from '@/app/sessions/workspace'
import { ClientError } from '@/domain/errors'
import type { Administration } from '@/domain/admin/console'
import type { Listing, RoomDetail, RoomFilter } from '@/domain/admin/rooms'
import { validEdit, type RoomPatch } from '@/domain/room-settings'
import { t } from '@/i18n'
import { ActionButton, Notice, SearchField, SelectField, Spinner } from '@/ui/components'
import { fullTime, participants } from '@/ui/shared/format'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import ConfirmOperation from '@/ui/shared/ConfirmOperation.vue'
import RoomEdit from '../rooms/RoomEdit.vue'

const { ws, api } = defineProps<{ ws: Workspace; api: Administration }>()
const query = ref('')
const filter = ref<RoomFilter | 'all'>('all')
const labels = computed(() => ({
  all: t('admin.all'), c: t('rooms.publicChannel'), p: t('rooms.privateChannel'), d: t('rooms.direct'),
  teams: t('rooms.teams'), discussions: t('rooms.discussions'), other: t('admin.rooms'),
}))
const types = computed(() => (['all', 'c', 'p', 'd', 'teams', 'discussions'] as const).map(value => ({ value, label: labels.value[value] })))
const selected = shallowRef<RoomDetail>()
const room = computed(() => selected.value?.room)
const rights = computed(() => room.value && !room.value.abac && !room.value.federated && ws.online
  ? ws.management.rights(room.value) : undefined)
const operations = computed(() => rights.value?.operations.filter(
  (id): id is 'archive' | 'unarchive' | 'delete' => id === 'archive' || id === 'unarchive' || id === 'delete' && !room.value?.teamId,
) ?? [])
const action = ref<'archive' | 'unarchive' | 'delete'>()
const editing = ref(false)
const task = useWorkspaceTask(ws)
const saved = ref(false)
const { items, total, busy, error, load, reset } = usePagedResults(ws, () => [query.value, filter.value],
  offset => api.rooms.list(query.value, filter.value, offset))

function open(id: string) {
  saved.value = false
  void task.run(async () => {
    const data = await api.rooms.detail(id)
    if (task.current()) selected.value = data
  })
}

async function save(patch: RoomPatch, listing?: Listing) {
  if (!room.value || !rights.value?.edit || !ws.management.allowed('view-room-administration') ||
    Object.keys(patch).length && !validEdit(room.value, rights.value, patch)) throw new ClientError('denied')
  await api.rooms.save(room.value, patch, listing)
}

async function act() {
  if (!room.value || !action.value || !operations.value.includes(action.value)) throw new ClientError('denied')
  await api.rooms.act(room.value, action.value)
}
function done() {
  if (!task.current()) return
  editing.value = false
  action.value = selected.value = undefined
  saved.value = true
  reset()
  void ws.refreshRooms().catch(issue => ws.error(issue))
}
</script>

<template>
  <RoomEdit v-if="selected && room && editing" :ws="ws" :room="room" :info="selected.info"
    :administration="{ listing: selected.listing, save }" @close="editing = false" @saved="done"/>
  <ConfirmOperation v-else-if="selected && action" :ws="ws" :target="selected.title" :execute="act"
    :title="t(action === 'delete' ? 'rooms.deleteRoom' : action === 'archive' ? 'rooms.archive' : 'rooms.unarchive')"
    :description="t(action === 'delete' ? 'rooms.deleteHint' : action === 'archive' ? 'rooms.archiveHint' : 'rooms.unarchiveHint')"
    :destructive="action !== 'unarchive'" :type-name="action === 'delete'" @cancel="action = undefined" @done="done"/>
  <div v-else-if="selected" class="stack">
    <ActionButton variant="link" class="back" @click="selected = undefined"><ArrowLeft class="sm"/>{{ t('admin.back') }}</ActionButton>
    <div>
      <h4>{{ selected.title }}</h4>
      <p class="help">{{ labels[selected.type] }} · {{ participants(selected.members) }} · {{ t('admin.messageCount', { count: selected.messages }) }}</p>
      <p class="help" v-if="selected.info.created">{{ selected.creator }} · {{ fullTime(selected.info.created) }}</p>
    </div>
    <p v-if="selected.info.topic">{{ selected.info.topic }}</p>
    <p v-if="selected.info.description">{{ selected.info.description }}</p>
    <div class="split separator" v-if="room">
      <ActionButton v-if="rights?.edit" variant="primary" @click="editing = true">{{ t('rooms.edit') }}</ActionButton>
      <ActionButton v-for="id in operations" :key="id" :variant="id === 'delete' ? 'danger' : undefined"
        @click="action = id">{{ t(id === 'delete' ? 'rooms.deleteRoom' : id === 'archive' ? 'rooms.archive' : 'rooms.unarchive') }}</ActionButton>
    </div>
  </div>
  <div v-else class="stack">
    <div class="toolbar">
      <SearchField v-model="query" :label="t('admin.findRoom')" :placeholder="t('admin.findRoom')" :clear-label="t('common.clear')"/>
      <SelectField v-model="filter" :options="types" :label="t('admin.filter')"/>
    </div>
    <Notice v-if="saved" role="status">{{ t('admin.saved') }}</Notice>
    <Notice v-if="task.error.value" tone="error">{{ task.error.value }}</Notice>
    <Spinner v-if="task.busy.value"/>
    <WorkspaceResults :count="items.length" :total="total" :error="error" :busy="busy" @load="load">
      <WorkspaceRow v-for="item in items" :key="item.id" :title="item.title" :subtitle="[labels[item.type], item.creator].filter(Boolean).join(' · ')"
        :disabled="task.busy.value" :detail="item.archived ? t('rooms.archived') : participants(item.members)" @select="open(item.id)"/>
    </WorkspaceResults>
  </div>
</template>
