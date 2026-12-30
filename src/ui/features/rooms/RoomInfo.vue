<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref } from 'vue'
import { Bell, Hash, Star, Users } from '@lucide/vue'
import { t } from '@/i18n'
import { useClient } from '@/ui/composables/useClient'
import type { Workspace } from '@/app/sessions/workspace'
import { federationRestriction } from '@/domain/history'
import { problem } from '@/domain/errors'
import type { Room } from '@/domain/model'
import type { RoomInfo } from '@/domain/room-tools'
import { ActionButton, Notice, Spinner } from '@/ui/components'
import Avatar from '@/ui/shared/Avatar.vue'
import RoomIcon from '@/ui/shared/RoomIcon.vue'
import { fullTime, participants } from '@/ui/shared/format'
import RoomOperations from './RoomOperations.vue'
import RoomEdit from './RoomEdit.vue'
import RichText from '../messages/RichText.vue'

const app = useClient()
const { ws, room } = defineProps<{ ws: Workspace; room: Room }>()
const data = ref<RoomInfo>()
const busy = ref(false)
const RoomExportPanel = defineAsyncComponent(() => import('./RoomExport.vue'))
const editing = ref(false)
const exporting = ref(false)
const rights = computed(() => ws.management.rights(room))
async function saved() {
  editing.value = false
  app.notice('rooms.updated')
  await load()
}
const error = ref('')
const type = computed(() => room.type === 'd' ? room.peer ? '@' + room.peer : t('rooms.direct') :
  room.teamMain ? t(room.type === 'p' ? 'rooms.privateTeam' : 'rooms.publicTeam') :
    t(room.type === 'p' ? 'rooms.privateChannel' : 'rooms.publicChannel'))
const federationError = computed(() => federationRestriction(room))
const fields = computed(() => [
  [t('rooms.announcement'), data.value?.announcement],
  [t('rooms.roomTopic'), data.value ? data.value.topic : room.topic],
  [t('rooms.description'), data.value?.description],
  [t('rooms.team'), data.value?.team],
  [t('rooms.parent'), data.value?.parent],
] as const)
async function load() {
  if (!ws.online || busy.value) return
  busy.value = true
  error.value = ''
  try { data.value = await ws.management.info(room.id) }
  catch (e) { error.value = t(problem(e).key); ws.error(e, true) }
  finally { busy.value = false }
}
const emit = defineEmits<{ open: [panel: 'members' | 'roomNotifications' | 'teamRooms'] }>()
onMounted(load)
</script>

<template>
  <RoomExportPanel v-if="exporting" :ws="ws" :room="room" @close="exporting = false"/>
  <RoomEdit v-else-if="editing && data" :ws="ws" :room="room" :info="data" @close="editing = false" @saved="saved"/>
  <div v-else class="stack details">
    <div class="identity flex">
      <span v-if="room.directMembers" class="symbol"><Users/></span>
      <Avatar v-else-if="room.type === 'd'" :ws="ws" :username="room.peer" :name="room.title" size="large" preview presence/>
      <Avatar v-else-if="room.avatarTag" :ws="ws" :name="room.title" :room-id="room.id" :tag="room.avatarTag" size="large" square preview/>
      <span v-else class="symbol"><RoomIcon :room="room"/></span>
      <div class="grow"><h3>{{ room.title }}</h3><span class="help">{{ type }}</span></div>
    </div>
    <div class="shortcuts">
      <ActionButton v-if="rights.edit" small :disabled="!ws.online || !data || busy" @click="editing = true">{{ t('rooms.edit') }}</ActionButton>
      <ActionButton small :disabled="!ws.online" @click="ws.run(() => ws.rooms.toggle(room, 'favorite'))">
        <Star :fill="room.favorite ? 'currentColor' : 'none'"/>{{ t(room.favorite ? 'rooms.unfavorite' : 'rooms.favorite') }}
      </ActionButton>
      <ActionButton small :disabled="!ws.online" @click="emit('open', 'roomNotifications')"><Bell/>{{ t('rooms.roomNotifications') }}</ActionButton>
      <ActionButton v-if="room.peerId && room.peer && !room.directMembers" small
        @click="app.showPerson({ id: room.peerId, username: room.peer, name: room.title })">{{ t('rooms.personCard') }}</ActionButton>
      <ActionButton v-if="room.federation?.blocked !== 'legacy'" small @click="emit('open', 'members')"><Users/>{{ room.members ? participants(room.members) : t('rooms.members') }}</ActionButton>
      <ActionButton v-if="ws.management.allowed('mail-messages', room)" small @click="exporting = true">{{ t('rooms.exportMessages') }}</ActionButton>
      <ActionButton v-if="room.teamId" small @click="emit('open', 'teamRooms')"><Hash/>{{ t('rooms.teamChannels') }}</ActionButton>
    </div>
    <Notice v-if="room.abac">{{ t('rooms.classified') }}</Notice>
    <Notice v-if="room.encrypted">{{ t('chat.encryptedRoom') }}</Notice>
    <Notice v-if="room.abacLocked" tone="warning">{{ t('errors.classificationRequired') }}</Notice>
    <Notice v-else-if="federationError" tone="warning">{{ t(federationError) }}</Notice>
    <Notice v-else-if="room.archived || data?.broadcast || data?.readOnly || room.readOnly">
      {{ t(room.archived ? 'rooms.archived' : data?.broadcast ? 'rooms.broadcast' : 'rooms.roomReadOnly') }}
    </Notice>
    <Spinner v-if="busy"/>
    <Notice v-if="error" tone="error">{{ error }} <ActionButton variant="link" @click="load">{{ t('common.retry') }}</ActionButton></Notice>
    <dl>
      <template v-if="room.federation">
        <dt>{{ t('rooms.federation') }}</dt>
        <dd>{{ room.federation.protocol }}<bdi v-if="room.federation.origin"> · {{ room.federation.origin }}</bdi></dd>
      </template>
      <template v-for="[label, value] in fields" :key="label">
        <template v-if="value"><dt>{{ label }}</dt><dd><RichText :ws="ws" :text="value"/></dd></template>
      </template>
      <template v-if="data?.creator && room.type !== 'd'"><dt>{{ t('rooms.creator') }}</dt><dd>{{ data.creator }}</dd></template>
      <template v-if="data?.created"><dt>{{ t('rooms.created') }}</dt><dd>{{ fullTime(data.created) }}</dd></template>
      <template v-if="data?.messages != null"><dt>{{ t('rooms.messageCount') }}</dt><dd>{{ data.messages }}</dd></template>
      <template v-if="room.directMembers"><dt>{{ t('rooms.groupDM') }}</dt><dd>{{ room.directMembers.join(', ') }}</dd></template>
      <dt>{{ t('rooms.roomId') }}</dt><dd>{{ room.id }}</dd>
    </dl>
    <RoomOperations v-if="data && !busy && !error" :ws="ws" :room="room" @changed="load"/>
  </div>
</template>

<style scoped>
.details { overflow-wrap: anywhere; }
.identity { gap: var(--space-12); }
.symbol { display: grid; place-items: center; width: var(--control-lg); height: var(--control-lg);
  background: var(--accent-bg); color: var(--accent-text); border-radius: var(--radius-surface); }
.shortcuts { display: flex; gap: var(--space-6); flex-wrap: wrap; }
dl, dd { margin: 0; user-select: text; }
dt { color: var(--muted); font-size: var(--text-caption); margin-bottom: var(--space-4); }
dd { margin-bottom: var(--space-16); line-height: var(--line-message); }
</style>
