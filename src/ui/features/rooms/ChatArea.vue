<script setup lang="ts">
import { t } from '@/i18n'
import { ActionButton, DialogFrame, FormActions, IconButton, Menu, MenuItem, Spinner } from '@/ui/components'
import { computed, nextTick, ref, watch } from 'vue'
import {
  ArrowLeft, Bell, BellOff, CheckCheck, CircleDot, Ellipsis, Files, Hash,
  LockKeyhole, LogOut, MessagesSquare, Pin, Search, Star, Users,
} from '@lucide/vue'
import { useClient } from '@/ui/composables/useClient'
import type { Panel, Workspace } from '@/app/sessions/workspace'
import { participants, presenceLabel } from '@/ui/shared/format'
import Avatar from '@/ui/shared/Avatar.vue'
import RoomIcon from '@/ui/shared/RoomIcon.vue'
import RoomPanel from './RoomPanel.vue'
import Timeline from '../messages/Timeline.vue'

const app = useClient()

const props = defineProps<{ ws: Workspace }>()
const { ws } = props
const room = computed(() => ws.room)
const collection = computed(() => ws.state.panel === 'thread' ? ws.state.previousPanel : ws.state.panel)
const leaving = ref(false)
const area = ref<HTMLElement>()
let opener: HTMLElement | undefined
let threadOpener: HTMLElement | undefined
watch(() => [ws.state.current, ws.state.panel] as const, async ([rid, panel], [before, previous]) => {
  if (rid !== before || app.ui.compact) {
    opener = threadOpener = undefined
    return
  }
  const active = document.activeElement
  const trigger = active instanceof HTMLElement && area.value?.contains(active)
    ? active : area.value?.querySelector<HTMLElement>('[aria-haspopup][aria-expanded="true"]') ?? undefined
  if (!previous && panel) opener = trigger
  if (panel === 'thread' && previous && previous !== 'thread') threadOpener = trigger
  if (!panel || previous === 'thread') {
    const target = panel ? threadOpener : opener
    threadOpener = undefined
    if (!panel) opener = undefined
    await nextTick()
    if (target?.isConnected && !app.ui.dialog && ws.state.current === rid && ws.state.panel === panel) {
      target.focus({ preventScroll: true })
    }
  }
})
const summary = computed(() => {
  const r = room.value
  if (!r) return ''
  if (r.parentId) return t('rooms.discussionIn', { room: ws.findRoom(r.parentId)?.title || r.topic || t('rooms.parent') })
  if (r.teamMain) return r.type === 'p' ? t('rooms.privateTeam') : t('rooms.publicTeam')
  if (r.teamId) {
    const team = ws.state.rooms.find(other => other.teamMain && other.teamId === r.teamId)
    if (team) return t('rooms.teamIn', { team: team.title })
  }
  if (r.type === 'd') {
    const person = ws.state.profiles.get(r.peer ?? '')
    return person?.statusText || (person?.status ? presenceLabel.value[person.status] : '@' + (r.peer ?? r.name))
  }
  return r.topic || (r.type === 'p' ? t('rooms.privateChannel') : t('rooms.publicChannel'))
})
function toggle(panel: Panel) {
  if (ws.state.panel === panel) ws.threads.closePanel()
  else { ws.threads.closePanel(); ws.state.panel = panel }
}
async function leave() {
  const current = room.value
  if (!current) return
  await ws.run(async () => {
    await ws.rooms.leave(current)
    if (app.active !== ws) return
    leaving.value = false
    app.ui.mobileRoom = false
    if (ws.room) await ws.openRoom(ws.room.id)
  })
}
</script>

<template>
  <main ref="area" class="room-view">
    <div v-if="room" class="chat grow" :class="{ split: ws.state.panel }" :inert="app.ui.compact && !!ws.state.panel">
      <header class="section-header">
        <IconButton v-if="app.ui.compact" :label="t('rooms.backToRooms')" @click="app.ui.mobileRoom = false"><ArrowLeft class="lg"/></IconButton>
        <Avatar v-if="room.type === 'd'" :ws="ws" :name="room.title" :username="room.peer" presence/>
        <button v-else class="channel" :title="t('rooms.roomMembers')" :aria-label="t('rooms.roomMembers')" @click="toggle('members')">
          <RoomIcon :room="room"/>
        </button>
        <div class="grow names">
          <div class="flex">
            <h2 class="clip">{{ room.title }}</h2>
            <IconButton class="favorite" :aria-pressed="room.favorite"
              :label="room.favorite ? t('rooms.unfavorite') : t('rooms.favorite')" :disabled="!ws.online" @click="ws.run(() => ws.rooms.toggle(room!, 'favorite'))">
              <Star class="sm" :fill="room.favorite ? 'currentColor' : 'none'" />
            </IconButton>
          </div>
          <div class="subtitle clip" :title="summary">{{ summary }}</div>
        </div>
        <div class="room-tools">
          <button v-if="room.type !== 'd'" class="members" :title="participants(room.members)" :aria-label="t('rooms.members')" @click="toggle('members')"><Users/><span>{{ room.members || '' }}</span></button>
          <IconButton v-if="ws.server.threads" class="thread-tool" :aria-pressed="ws.state.panel === 'threads'" :label="t('rooms.threads')" @click="toggle('threads')"><MessagesSquare/><i v-if="room.threadUnread.length"/></IconButton>
          <IconButton class="pins" :aria-pressed="ws.state.panel === 'pinned'" :label="t('rooms.pinned')" @click="toggle('pinned')"><Pin/></IconButton>
          <IconButton :label="t('rooms.search')" :aria-pressed="ws.state.panel === 'search'" :disabled="room.encrypted" @click="toggle('search')"><Search class="lg"/></IconButton>
          <Menu :label="t('rooms.menu')">
            <template #trigger><Ellipsis class="lg"/></template>
            <MenuItem @select="toggle('members')"><Users/> {{ t('rooms.members') }}</MenuItem>
            <MenuItem v-if="ws.server.threads" @select="toggle('threads')"><MessagesSquare/> {{ t('rooms.threads') }}</MenuItem>
            <MenuItem v-if="room.teamId" @select="toggle('teamRooms')"><Hash/> {{ t('rooms.teamChannels') }}</MenuItem>
            <MenuItem v-if="room.parentId" @select="ws.run(() => ws.navigate(room!.parentId!))"><ArrowLeft/> {{ t('rooms.parent') }}</MenuItem>
            <MenuItem v-else-if="ws.server.discussions !== false && !room.federated" @select="toggle('discussions')"><MessagesSquare/> {{ t('rooms.discussions') }}</MenuItem>
            <MenuItem @select="toggle('pinned')"><Pin/> {{ t('rooms.pinned') }}</MenuItem>
            <MenuItem @select="toggle('starred')"><Star/> {{ t('rooms.starred') }}</MenuItem>
            <MenuItem @select="toggle('files')"><Files/> {{ t('rooms.files') }}</MenuItem>
            <MenuItem v-if="ws.encryption && (room.encrypted || ws.server.encryption?.enabled && room.type !== 'c' && !room.federated)" @select="app.dialog('encryption')"><LockKeyhole/> {{ t('common.encryption') }}</MenuItem>
            <hr/>
            <MenuItem :disabled="!ws.online" @select="ws.run(() => ws.rooms.toggle(room!, 'muted'))"><Bell v-if="room.muted"/><BellOff v-else/> {{ room.muted ? t('rooms.unmute') : t('rooms.mute') }}</MenuItem>
            <MenuItem :disabled="!ws.online || ws.rooms.activeReads.has(room.id) || room.encrypted && room.keyState !== 'ready'"
              @select="ws.rooms.read(room, !!room.unread || room.alert)"><CheckCheck v-if="room.unread || room.alert"/><CircleDot v-else/> {{ room.unread || room.alert ? t('rooms.markRead') : t('rooms.markUnread') }}</MenuItem>
            <hr/>
            <MenuItem danger :disabled="!ws.online" @select="leaving = true"><LogOut/> {{ room.type === 'd' ? t('rooms.hideChat') : room.teamMain ? t('rooms.leaveTeam') : t('rooms.leaveRoom') }}</MenuItem>
          </Menu>
        </div>
      </header>
      <Timeline :key="room.id" :ws="ws"/>
      <DialogFrame v-if="leaving" :title="room.type === 'd' ? t('rooms.confirmHide') : room.teamMain ? t('rooms.confirmLeaveTeam') : t('rooms.confirmLeaveRoom')" @close="leaving = false">
        <div class="stack">
          <p>{{ t('rooms.removedFromList', { room: room.title }) }} {{ room.type === 'p' ? t('rooms.needInvite') : '' }}</p>
          <FormActions destructive @cancel="leaving = false" @confirm="leave">
            {{ room.type === 'd' ? t('rooms.hide') : t('rooms.leave') }}
          </FormActions>
        </div>
      </DialogFrame>
    </div>
    <div v-else class="empty">
      <Spinner v-if="ws.state.busy" :label="t('rooms.loading')"/>
      <template v-else>
        <div class="pictogram"><MessagesSquare/></div>
        <h2>{{ ws.online ? t('rooms.getStarted') : t('rooms.offline') }}</h2>
        <ActionButton v-if="ws.online" variant="primary" @click="app.dialog('directory')">{{ t('common.findPeople') }}</ActionButton>
        <ActionButton v-else variant="primary" @click="ws.reconnect()">{{ t('common.retry') }}</ActionButton>
        <button v-if="app.ui.compact" class="link" @click="app.ui.mobileRoom = false">{{ t('rooms.showRooms') }}</button>
      </template>
    </div>
    <RoomPanel v-if="room && collection" v-show="ws.state.panel !== 'thread'" :key="room.id + collection" :ws="ws" :panel="collection"/>
    <RoomPanel v-if="room && ws.state.panel === 'thread'" :key="room.id + ':thread:' + ws.state.thread" :ws="ws" panel="thread"/>
  </main>
</template>

<style scoped>
.room-view,.chat { display: flex; min-height: 0; min-width: 0; }
.room-view { position: relative; flex: 1; }
.chat { flex-direction: column; padding-top: var(--safe-top); }
header { padding: 0 calc(var(--gutter) - var(--space-6)) 0 var(--gutter); gap: var(--space-12); }
.channel { width: var(--room-symbol); height: var(--room-symbol); background: var(--fill); color: var(--secondary);
  border-radius: var(--radius-surface); flex-shrink: 0; }
.channel:hover { background: var(--hover); }
.channel svg { width: var(--icon-lg); height: var(--icon-lg); }
.names .flex { gap: var(--space-6); }
.names h2 { font-size: var(--text-title); font-weight: var(--weight-bold); }
.favorite { width: 23px; height: 23px; border-radius: var(--radius-inline); }
.favorite[aria-pressed=true], .favorite[aria-pressed=true]:hover:not(:disabled) { color: var(--favorite); }
.room-tools { display: flex; gap: var(--space-4); align-items: center; flex-shrink: 0; }
.members { gap: var(--space-6); padding: var(--space-6) var(--space-8); min-height: var(--control-sm);
  font-weight: var(--weight-medium); font-size: var(--text-small); color: var(--secondary); }
.members:hover { background: var(--hover); }
.thread-tool { position: relative; }
.thread-tool i { position: absolute; top: 3px; right: 3px; background: var(--accent); height: 7px; width: 7px;
  border-radius: var(--radius-circle); }
@media (max-width: 1130px) { .pins { display: none; } }
@media (max-width: 880px) { .members,.channel { display: none; } }
@media (max-width: 760px) {
  header { padding: 0 var(--space-8); gap: var(--space-4); }
  .subtitle { font-size: var(--text-time); }
  .names h2 { font-size: var(--text-heading); }
  .room-tools { gap: 0; }
  .room-tools .icon { width: 33px; }
}
</style>
