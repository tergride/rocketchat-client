<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Ellipsis, Link2, Unlink } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { problem } from '@/domain/errors'
import type { Room, RelatedRoom } from '@/domain/model'
import { linkableChannel, type TeamCandidate, type TeamChannelChange, type TeamLinkReview } from '@/domain/room-settings'
import { ActionButton, CheckField, DialogFrame, FormActions, Menu, MenuItem, Notice, SearchField, Spinner, TextField } from '@/ui/components'
import RoomEntry from './RoomEntry.vue'

const { ws, team } = defineProps<{ ws: Workspace; team: Room; items: RelatedRoom[] }>()
const emit = defineEmits<{ changed: [] }>()
const request = ref<TeamChannelChange>()
const selected = ref<RelatedRoom>()
const locked = ref<RelatedRoom>()
const code = ref('')
const joinError = ref('')
const joining = ref(false)

function cancelJoin() {
  if (joining.value) return
  code.value = ''
  locked.value = undefined
  joinError.value = ''
}

async function openChannel(channel: RelatedRoom) {
  if (joining.value || ws.room?.id !== team.id) return
  joining.value = true
  joinError.value = ''
  try {
    await ws.openRelated(channel.id, locked.value ? code.value : undefined)
    code.value = ''
    locked.value = undefined
  } catch (e) {
    const issue = problem(e)
    if (issue.key === 'rooms.joinCodeError' || locked.value) {
      if (locked.value) joinError.value = t(issue.key)
      code.value = ''
      locked.value = channel
    } else ws.error(e)
  } finally { joining.value = false }
}
const term = ref('')
const error = ref('')
const busy = ref(false)
const reviews = ref<TeamLinkReview[]>([])
const remote = ref<TeamCandidate[]>([])
const searching = ref(false)
const searchError = ref('')
const can = (key: string) => !team.archived && ws.online && ws.management.allowed(key, team)
const selectedAll = computed(() => request.value?.kind !== 'attach' ||
  request.value.ids.length > 0 && request.value.ids.length === reviews.value.length &&
  !!can('move-room-to-team') && reviews.value.every(item => !item.abac))
const matching = computed(() => {
  const keyword = term.value.trim().toLocaleLowerCase()
  const items = new Map<string, TeamCandidate>()
  for (const item of reviews.value) items.set(item.id, item)
  for (const room of ws.state.rooms) {
    if (!linkableChannel(room) || ![room.title, room.name].some(value => value.toLocaleLowerCase().includes(keyword))) continue
    items.set(room.id, { id: room.id, title: room.title, name: room.name, abac: !!room.abac })
  }
  for (const item of remote.value) {
    const local = ws.findRoom(item.id)
    if (local && !linkableChannel(local)) continue
    if (!local || !items.has(item.id)) items.set(item.id, item)
    else if (item.abac) items.set(item.id, { ...items.get(item.id)!, abac: true })
  }
  return [...items.values()].filter(item => !item.abac)
})
watch([() => request.value?.kind === 'attach' && can('move-room-to-team'), term], ([open, value], _, cleanup) => {
  remote.value = []
  searchError.value = ''
  searching.value = open
  if (!open) return
  let active = true
  const timer = setTimeout(async () => {
    try {
      const result = await ws.management.teamCandidates(team, value.trim())
      if (active) remote.value = result
    } catch (issue) {
      if (active && !['missing', 'unsupported'].includes(problem(issue).reason)) searchError.value = t(problem(issue).key)
    } finally { if (active) searching.value = false }
  }, value.trim() ? 350 : 0)
  cleanup(() => { active = false; clearTimeout(timer) })
})
const label = computed(() => {
  const change = request.value
  if (change?.kind === 'attach') return t('rooms.linkChannels')
  if (change?.kind === 'default') return t(change.auto ? 'rooms.autoJoin' : 'rooms.manualJoin')
  return t('rooms.unlinkChannel')
})
function review(change: TeamChannelChange, channel?: RelatedRoom) {
  resetSelection()
  term.value = error.value = ''
  selected.value = channel
  request.value = change
}
function resetSelection() {
  reviews.value = []
  if (request.value?.kind === 'attach') request.value.ids = []
}
function close() {
  if (busy.value) return
  request.value = undefined
  resetSelection()
}
async function toggle(item: TeamCandidate) {
  const change = request.value
  if (change?.kind !== 'attach' || busy.value) return
  error.value = ''
  if (change.ids.includes(item.id)) {
    change.ids = change.ids.filter(id => id !== item.id)
    reviews.value = reviews.value.filter(value => value.id !== item.id)
    return
  }
  busy.value = true
  change.ids.push(item.id)
  try {
    const review = await ws.management.reviewLink(team, item)
    if (request.value === change) reviews.value.push(review)
  } catch (e) {
    change.ids = change.ids.filter(id => id !== item.id)
    error.value = t(problem(e).key)
  } finally { busy.value = false }
}
async function submit() {
  const change = request.value
  if (!change || busy.value || !ws.online || !selectedAll.value) return
  busy.value = true
  error.value = ''
  try {
    await ws.management.manageChannel(team, change, reviews.value)
    request.value = undefined
    resetSelection()
    emit('changed')
  } catch (e) {
    const issue = problem(e)
    if (issue.reason === 'conflict' || issue.reason === 'denied') resetSelection()
    error.value = t(issue.key)
  } finally { busy.value = false }
}
</script>

<template>
  <ActionButton v-if="can('move-room-to-team')" small :disabled="!ws.online" class="attach"
    @click="review({ kind: 'attach', ids: [] })"><Link2 class="sm"/>{{ t('rooms.linkChannels') }}</ActionButton>
  <div v-for="channel in items" :key="channel.id">
    <div class="flex">
      <RoomEntry class="person grow" :room="channel" :joined="!!ws.findRoom(channel.id)" :disabled="joining" @click="openChannel(channel)"/>
      <Menu v-if="ws.online && (can('remove-team-channel') || can('edit-team-channel'))" :label="t('rooms.channelActions', { name: channel.title })">
        <template #trigger><Ellipsis/></template>
        <MenuItem v-if="can('edit-team-channel')" @select="review({ kind: 'default', id: channel.id, auto: !channel.autoJoin }, channel)">
          {{ t(channel.autoJoin ? 'rooms.manualJoin' : 'rooms.autoJoin') }}
        </MenuItem>
        <MenuItem v-if="can('remove-team-channel')" @select="review({ kind: 'detach', id: channel.id }, channel)">
          <Unlink/>{{ t('rooms.unlinkChannel') }}
        </MenuItem>
      </Menu>
    </div>
    <p v-if="channel.autoJoin" class="help">{{ t('rooms.autoJoinOn') }}</p>
  </div>
  <DialogFrame v-if="locked" :title="locked.title" @close="cancelJoin">
    <form class="stack" @submit.prevent="openChannel(locked)">
      <TextField v-model="code" type="password" :label="t('rooms.joinCode')" required autocomplete="off"/>
      <Notice v-if="joinError" tone="error">{{ joinError }}</Notice>
      <FormActions submit :busy="joining" :disabled="!code || !ws.online" @cancel="cancelJoin">{{ t('common.join') }}</FormActions>
    </form>
  </DialogFrame>
  <DialogFrame v-if="request" :title="label" @close="close">
    <div class="stack">
      <h3>{{ team.title }}{{ selected ? ' · ' + selected.title : '' }}</h3>
      <template v-if="request.kind === 'attach'">
        <p>{{ t('rooms.ownerChannels') }}</p>
        <SearchField v-model="term" :label="t('rooms.searchChannels')" :clear-label="t('rooms.clearSearch')"/>
        <CheckField v-for="candidate in matching" :key="candidate.id" :model-value="request.ids.includes(candidate.id)"
          :disabled="busy || !can('move-room-to-team')" @update:model-value="toggle(candidate)">{{ candidate.title }}</CheckField>
        <Spinner v-if="searching" :label="t('common.loadingLabel')"/>
        <Notice v-else-if="searchError" tone="warning">{{ searchError }}</Notice>
        <p v-else-if="!matching.length" class="help">{{ t('rooms.noMatches') }}</p>
      </template>
      <Notice v-else-if="request.kind === 'detach'">{{ t('rooms.detachHint') }}</Notice>
      <Notice v-else-if="request.auto" tone="warning">{{ t('rooms.autoJoinHint') }}</Notice>
      <Notice v-else>{{ t('rooms.manualJoinHint') }}</Notice>
      <Notice v-if="error" tone="error">{{ error }}</Notice>
      <FormActions :disabled="!ws.online || !selectedAll" :busy="busy" @cancel="close" @confirm="submit">{{ label }}</FormActions>
    </div>
  </DialogFrame>
</template>

<style scoped>
.attach { width: 100%; margin-bottom: var(--space-12); }
.help { margin-left: var(--space-12); }
</style>
