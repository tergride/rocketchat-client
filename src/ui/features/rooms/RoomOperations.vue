<script setup lang="ts">
import { computed, ref } from 'vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { problem } from '@/domain/errors'
import type { Room } from '@/domain/model'
import type { RoomOperation, TeamMemberChannel } from '@/domain/room-settings'
import TeamChannelSelection from './TeamChannelSelection.vue'
import { ActionButton, DialogFrame, FormActions, Notice, TextField } from '@/ui/components'
import { useClient } from '@/ui/composables/useClient'

const { ws, room } = defineProps<{ ws: Workspace; room: Room }>()
const app = useClient()
const emit = defineEmits<{ changed: [] }>()
const options = computed(() => ws.management.rights(room).operations)
const selected = ref<{ code: RoomOperation; room: Room }>()
const channels = ref<TeamMemberChannel[]>([])
const destructive = computed(() => selected.value?.code === 'delete' || channels.value.length > 0)
const name = ref('')
const error = ref('')
const busy = ref(false)
const labels = computed(() => ({
  archive: t('rooms.archive'), unarchive: t('rooms.unarchive'), toTeam: t('rooms.toTeam'),
  toChannel: t('rooms.toChannel'), delete: t(room.teamMain ? 'rooms.deleteTeam' : 'rooms.deleteRoom'),
}))
function review(code: RoomOperation) {
  name.value = error.value = ''
  channels.value = []
  selected.value = { code, room: { ...room } }
}
const allowed = computed(() => !!selected.value && options.value.includes(selected.value.code) &&
  selected.value.room.title === room.title && selected.value.room.teamId === room.teamId &&
  selected.value.room.id === room.id && !!selected.value.room.abac === !!room.abac &&
  ws.online && (!destructive.value || name.value === room.title))
async function submit() {
  const request = selected.value
  if (busy.value || !request || !allowed.value) return
  busy.value = true
  error.value = ''
  try {
    await ws.management.operate(request.room, request.code, [...channels.value], {
      name: name.value,
    })
    selected.value = undefined
    emit('changed')
    if (app.active === ws) app.notice('rooms.updated')
  } catch (e) {
    const { key } = problem(e)
    if (key === 'errors.classificationChanged') {
      selected.value = undefined
      emit('changed')
      if (app.active === ws) app.notice(key)
    } else error.value = t(key)
  } finally { busy.value = false }
}
</script>

<template>
  <div v-if="options.length && ws.online" class="operations">
    <ActionButton v-for="action in options" :key="action" small :variant="action === 'delete' ? 'danger' : undefined"
      :disabled="!ws.online || busy" @click="review(action)">{{ labels[action] }}</ActionButton>
    <DialogFrame v-if="selected" :title="labels[selected.code]" @close="!busy && (selected = undefined)">
      <form class="stack" @submit.prevent="submit">
        <h3>{{ room.title }}</h3>
        <Notice :tone="destructive || selected.code === 'archive' ? 'warning' : undefined">
          {{ t(selected.code === 'archive' ? 'rooms.archiveHint' : selected.code === 'unarchive' ? 'rooms.unarchiveHint' :
            selected.code === 'delete' ? 'rooms.deleteHint' : selected.code === 'toTeam' ? 'rooms.toTeamHint' : 'rooms.toChannelHint') }}
        </Notice>
        <TeamChannelSelection v-if="room.teamMain && (selected.code === 'delete' || selected.code === 'toChannel')"
          v-model="channels" :ws="ws" :room="room" :user-id="ws.user.id" purpose="delete" :disabled="busy"/>
        <Notice v-if="channels.length" tone="warning">{{ t('rooms.channelsLost', { count: channels.length }) }}</Notice>
        <TextField v-if="destructive" v-model="name" autocomplete="off" :label="t('rooms.typeName', { name: room.title })" required/>
        <Notice v-if="error" tone="error">{{ error }}</Notice>
        <FormActions :disabled="!allowed" :busy="busy" :destructive="destructive" submit @cancel="selected = undefined">{{ labels[selected.code] }}</FormActions>
      </form>
    </DialogFrame>
  </div>
</template>

<style scoped>
.operations { display: flex; gap: var(--space-8); border-top: var(--border-line); flex-wrap: wrap; padding-top: var(--space-16); }
</style>
