<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { ArrowDown, ArrowLeft, ArrowUp, PhoneIncoming, PhoneOutgoing, RefreshCw } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { callStates, type CallDirection, type CallState, type HistoryFilter, type PhoneApi, type PhoneHistory } from '@/domain/phone'
import { useClient } from '@/ui/composables/useClient'
import { usePagedResults } from '@/ui/composables/usePagedResults'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'
import { ActionButton, CheckField, Disclosure, IconButton, Notice, SearchField, SelectField, Spinner } from '@/ui/components'
import WorkspaceResults from '@/ui/shared/WorkspaceResults.vue'
import WorkspaceRow from '@/ui/shared/WorkspaceRow.vue'
import { fullTime } from '@/ui/shared/format'

const { ws, api, initial } = defineProps<{ ws: Workspace; api: PhoneApi; initial: string }>()
const fromMessage = ref(!!initial)
const app = useClient()
const { run, busy: pending, error: issue, current } = useWorkspaceTask(ws)
const query = ref('')
const direction = ref<CallDirection | ''>('')
const states = ref<CallState[]>([])
const order = ref<HistoryFilter['order']>('ts')
const descending = ref(true)
const selected = shallowRef<PhoneHistory>()
const filters = computed<HistoryFilter>(() => ({
  query: query.value, states: states.value, direction: direction.value || undefined, order: order.value, descending: descending.value,
}))
const { items, total, load, reset, busy, error } = usePagedResults(ws, () => [filters.value, fromMessage.value],
  offset => fromMessage.value ? Promise.resolve({ items: [], total: 0 }) : api.log(filters.value, offset))
const stateLabel = (state: CallState) => t(`integrations.log_${state === 'error' ? 'failed' : state}`)
const directionLabel = (value: CallDirection) => t(value === 'inbound' ? 'integrations.incomingCall' : 'integrations.outgoingCall')
const duration = (value: number) => [Math.floor(value / 3600), Math.floor(value / 60) % 60, value % 60]
  .map(part => String(part).padStart(2, '0')).join(':')

async function show(id: string) {
  await run(async () => {
    const row = await api.item(id)
    if (current()) selected.value = row
  })
}
onMounted(async () => {
  if (!initial) return
  const id = initial
  if (!await run(async () => {
    const item = await api.call(id)
    if (current()) selected.value = item
  })) fromMessage.value = false
})

const direct = computed(() => {
  const item = selected.value
  return item && !item.external && item.userId
    ? ws.state.rooms.find(room => room.type === 'd' && !room.directMembers && room.peerId === item.userId)
    : undefined
})
const target = computed(() => {
  const item = selected.value
  return item && !item.external && direct.value && item.rid === direct.value.id ? item.message : undefined
})

async function message(item: PhoneHistory) {
  if (item.external || !item.userId) return
  await run(async () => {
    if (direct.value) await ws.openTarget(direct.value.id, target.value ?? '')
    else {
      if (!ws.client.people || !ws.management.allowed('create-d', undefined, true)) return
      const user = await ws.client.people.details({ id: item.userId, username: item.username })
      if (!current() || !user.username || !await ws.rooms.enter({ username: user.username }, current)) return
    }
    if (!current()) return
    app.ui.mobileRoom = true
    app.dialog('')
  })
}
</script>

<template>
  <Notice v-if="issue" tone="error">{{ issue }}</Notice>
  <Spinner v-if="fromMessage && !selected"/>
  <template v-else-if="selected">
    <ActionButton variant="link" @click="selected = undefined; fromMessage = false; issue = ''"><ArrowLeft/> {{ t('rooms.backToList') }}</ActionButton>
    <div class="field">
      <h3>{{ selected.caller || t('integrations.unknownCaller') }}</h3>
      <p v-if="selected.external">{{ selected.extension }}</p>
      <p v-else-if="selected.username" class="help">@{{ selected.username }}</p>
      <strong>{{ directionLabel(selected.direction) }} · {{ stateLabel(selected.state) }}</strong>
      <p v-if="selected.preventedBy" class="help">{{ selected.preventedBy }}</p>
      <time>{{ fullTime(selected.started) }}</time>
      <p v-if="selected.ended">{{ t('integrations.logEnd') }} · {{ fullTime(selected.ended) }}</p>
      <p>{{ t('integrations.logDuration') }} · {{ duration(selected.duration) }}</p>
    </div>
    <div class="actions">
      <ActionButton v-if="!selected.external && (direct || ws.client.people && ws.management.allowed('create-d', undefined, true))" :disabled="pending || !ws.online" @click="message(selected)">
        {{ target ? t('integrations.logMessage') : t('rooms.sendDM') }}
      </ActionButton>
    </div>
  </template>
  <template v-else>
    <div class="toolbar">
      <SearchField v-model="query" :label="t('integrations.findCalls')" :clear-label="t('common.clear')"/>
      <IconButton :label="t('admin.refresh')" :disabled="busy || !ws.online" @click="reset()"><RefreshCw/></IconButton>
    </div>
    <Disclosure :label="t('integrations.logFilter')">
      <div class="field">
        <SelectField v-model="direction" :label="t('integrations.logDirection')" :options="[
          { value: '', label: t('integrations.anyDirection') }, { value: 'inbound', label: t('integrations.inbound') },
          { value: 'outbound', label: t('integrations.outbound') },
        ]"/>
        <div class="toolbar">
          <SelectField v-model="order" :label="t('integrations.order')" :options="[
            { value: 'ts', label: t('integrations.logTime') }, { value: 'contact', label: t('integrations.logByName') },
            { value: 'direction', label: t('integrations.logDirection') }, { value: 'state', label: t('integrations.logByState') },
          ]"/>
          <IconButton :label="t(descending ? 'integrations.ascending' : 'integrations.descending')" @click="descending = !descending">
            <ArrowDown v-if="descending"/><ArrowUp v-else/>
          </IconButton>
        </div>
        <CheckField v-for="state in callStates.filter(s => s !== 'error')" :key="state" :model-value="states.includes(state)"
          @update:model-value="states = $event ? [...states, state] : states.filter(s => s !== state)">{{ stateLabel(state) }}</CheckField>
      </div>
    </Disclosure>
    <WorkspaceResults :count="items.length" :total="total" :busy="busy" :error="error" @load="load">
      <WorkspaceRow v-for="row in items" :key="row.id" :title="row.caller || t('integrations.unknownCaller')"
        :subtitle="directionLabel(row.direction) + ' · ' + stateLabel(row.state)" :disabled="pending || !ws.online" @select="show(row.id)">
        <template #icon><PhoneIncoming v-if="row.direction === 'inbound'"/><PhoneOutgoing v-else/></template>
        <time class="help">{{ fullTime(row.started) }} · {{ duration(row.duration) }}</time>
      </WorkspaceRow>
    </WorkspaceResults>
  </template>
</template>

<style scoped>
.toolbar { display: flex; align-items: center; gap: var(--space-8); }
.toolbar > :first-child { min-width: 0; flex: 1; }
.field { overflow-wrap: anywhere; }
</style>
