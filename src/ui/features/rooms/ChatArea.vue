<script setup lang="ts">
import { t } from '@/i18n'
import { ActionButton, DialogFrame, FormActions, Hint, IconButton, Menu, MenuItem, MenuSeparator, Spinner, restoreOverlayFocus } from '@/ui/components'
import { computed, defineAsyncComponent, nextTick, ref, watch } from 'vue'
import {
  ArrowLeft, AtSign, Bell, BellOff, CheckCheck, CircleDot, CornerLeftUp, Ellipsis, Eraser, Files, Hash, Headset, Info, SlidersHorizontal,
  Languages, LockKeyhole, LogOut, MessagesSquare, Pin, Search, Star, Users,
} from '@lucide/vue'
import { useMediaQuery } from '@/ui/composables/useMediaQuery'
import { useClient } from '@/ui/composables/useClient'
import type { Panel, Workspace } from '@/app/sessions/workspace'
import { participants, presenceLabel } from '@/ui/shared/format'
import Avatar from '@/ui/shared/Avatar.vue'
import type { TeamMemberChannel } from '@/domain/room-settings'
import TeamChannelSelection from './TeamChannelSelection.vue'
import RoomIcon from '@/ui/shared/RoomIcon.vue'
import RoomPanel from './RoomPanel.vue'
import { useRoomParent } from './useRoomParent'
import RoomAnnouncement from './RoomAnnouncement.vue'
import Timeline from '../messages/Timeline.vue'

const TranslationSettings = defineAsyncComponent(() => import('./TranslationSettings.vue'))

const app = useClient()

const props = defineProps<{ ws: Workspace }>()
const { ws } = props
const room = computed(() => ws.room)
watch(() => !!ws.state.current && ws.online && ws.server.displayRoles !== false && app.preferences.roleLabels &&
  !ws.account.preferences.hideRoles, enabled => ws.roleBadges.show(enabled), { immediate: true })
const legacy = computed(() => room.value?.federation?.blocked === 'legacy')
const collection = computed(() => ws.state.panel === 'thread' ? ws.state.previousPanel : ws.state.panel)
const leaving = ref(false)
const leaveChannels = ref<TeamMemberChannel[]>([])
const submittingLeave = ref(false)
watch(leaving, () => { leaveChannels.value = [] })
const translations = ref(false)
const canTranslate = computed(() => ws.server.translate && ws.client.messageTools && !room.value?.encrypted &&
  !room.value?.abac && !room.value?.federated && ws.management.allowed('auto-translate', room.value))
watch([() => ws.state.current, () => ws.online], ([rid, online], _, cleanup) => {
  leaving.value = false
  translations.value = false
  if (!rid || !online) return
  const timer = setTimeout(() => { void ws.management.load(rid) }, 350)
  cleanup(() => clearTimeout(timer))
}, { immediate: true })
const area = ref<HTMLElement>()
const overlay = useMediaQuery('(max-width: 1120px)')
const expanded = ref(false)
watch(() => ws.state.panel, panel => { if (!panel) expanded.value = false })
const covered = computed(() => (overlay.value || expanded.value) && !!ws.state.panel)
watch([covered, () => ws.state.panel], ([active, panel], _, cleanup) => {
  if (!active) return
  const frame = requestAnimationFrame(() => {
    const aside = [...area.value?.querySelectorAll('aside.panel') ?? []].find(item => item.getClientRects().length)
    if (!aside || aside.contains(document.activeElement) || app.ui.dialog) return
    const target = panel === 'search' ? aside.querySelector('input') : aside.querySelector<HTMLButtonElement>('header button')
    if (target) restoreOverlayFocus(() => target.focus({ preventScroll: true }))
  })
  cleanup(() => cancelAnimationFrame(frame))
}, { flush: 'post' })
let opener: HTMLElement | undefined
let threadOpener: HTMLElement | undefined
watch(() => [ws.state.current, ws.state.panel] as const, async ([rid, panel], [before, previous]) => {
  if (rid !== before) {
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
      restoreOverlayFocus(() => target.focus({ preventScroll: true }))
    }
  }
})
const { parent, parentLabel, openParent } = useRoomParent(ws)
const summary = computed(() => {
  const r = room.value
  if (!r) return ''
  if (r.type === 'l') return t('support.outside')
  if (r.parentId) return t('rooms.discussionIn', { room: parent.value?.title || r.topic || t('rooms.parent') })
  if (r.teamMain) return r.type === 'p' ? t('rooms.privateTeam') : t('rooms.publicTeam')
  if (r.teamId && parent.value) return t('rooms.teamIn', { team: parent.value.title })
  if (r.directMembers) return participants(r.members)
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
  if (!current || submittingLeave.value) return
  submittingLeave.value = true
  try {
    await ws.run(async () => {
      await ws.rooms.leave(current, [...leaveChannels.value])
      if (app.active !== ws) return
      leaving.value = false
      app.ui.mobileRoom = false
      if (ws.room) await ws.openRoom(ws.room.id)
    })
  } finally { submittingLeave.value = false }
}
</script>

<template>
  <main ref="area" id="chat-content" tabindex="-1" class="room-view">
    <div v-if="room" class="chat grow" :class="{ split: ws.state.panel }" :inert="covered">
      <header class="section-header">
        <IconButton v-if="app.ui.compact" :label="t('rooms.backToRooms')" @click="app.ui.mobileRoom = false"><ArrowLeft class="lg"/></IconButton>
        <Users v-if="room.directMembers" class="lg"/>
        <Avatar v-else-if="room.type === 'd'" :ws="ws" :name="room.title" :username="room.peer" presence/>
        <IconButton v-else-if="room.type === 'l'" :disabled="!ws.online" :label="t('support.details')" @click="app.support(room.id)"><Headset class="lg"/></IconButton>
        <span v-else-if="legacy" class="channel"><RoomIcon :room="room"/></span>
        <Hint v-else :text="t('rooms.roomMembers')">
          <ActionButton variant="plain" class="channel" :aria-label="t('rooms.roomMembers')" @click="toggle('members')">
            <Avatar v-if="room.avatarTag" :ws="ws" :name="room.title" :room-id="room.id" :tag="room.avatarTag" square/>
            <RoomIcon v-else :room="room"/>
          </ActionButton>
        </Hint>
        <div class="grow names">
          <div class="flex">
            <h2 class="clip">{{ room.title }}</h2>
            <IconButton class="favorite" :aria-pressed="room.favorite"
              :label="room.favorite ? t('rooms.unfavorite') : t('rooms.favorite')" :disabled="!ws.online" @click="ws.run(() => ws.rooms.toggle(room!, 'favorite'))">
              <Star class="sm" :fill="room.favorite ? 'currentColor' : 'none'" />
            </IconButton>
          </div>
          <Hint v-if="parent" :text="parentLabel">
            <ActionButton variant="plain" class="subtitle clip parent" :aria-label="parentLabel" @click="openParent">
              <CornerLeftUp class="sm"/><span class="clip"><template v-if="room.federation"><bdi>{{ room.federation.origin || room.federation.protocol }}</bdi> · </template>{{ app.ui.compact ? parent.title : summary }}</span>
            </ActionButton>
          </Hint>
          <Hint v-else :text="room.federation ? [room.federation.protocol, room.federation.origin, summary].filter(Boolean).join(' · ') : summary">
            <div class="subtitle clip">
              <template v-if="room.federation"><bdi>{{ room.federation.origin || room.federation.protocol }}</bdi> · </template>{{ summary }}
            </div>
          </Hint>
        </div>
        <div class="room-tools">
          <Hint v-if="!legacy && room.type !== 'l' && (room.type !== 'd' || room.directMembers)" :text="participants(room.members)">
            <ActionButton variant="plain" class="members" :aria-label="t('rooms.members') + ' · ' + room.members" @click="toggle('members')"><Users/><span>{{ room.members || '' }}</span></ActionButton>
          </Hint>
          <IconButton v-if="ws.server.threads" class="thread-tool" :aria-pressed="ws.state.panel === 'threads'" :label="t('rooms.threads')" @click="toggle('threads')"><MessagesSquare/><i v-if="room.threadUnread.length"/></IconButton>
          <IconButton v-if="!room.federated" class="pins" :aria-pressed="ws.state.panel === 'pinned'" :label="t('rooms.pinned')" @click="toggle('pinned')"><Pin/></IconButton>
          <IconButton :label="t('rooms.search')" :aria-pressed="ws.state.panel === 'search'" @click="toggle('search')"><Search class="lg"/></IconButton>
          <Menu :label="t('rooms.menu')">
            <template #trigger><Ellipsis class="lg"/></template>
            <MenuItem v-if="room.type === 'l'" :disabled="!ws.online" @select="app.support(room.id)"><Headset/> {{ t('support.details') }}</MenuItem>
            <MenuItem v-else @select="toggle('info')"><Info/> {{ t('rooms.info') }}</MenuItem>
            <MenuItem v-if="!legacy && room.type !== 'l'" @select="toggle('members')"><Users/> {{ t('rooms.members') }}</MenuItem>
            <MenuItem v-if="ws.server.threads" @select="toggle('threads')"><MessagesSquare/> {{ t('rooms.threads') }}</MenuItem>
            <MenuItem v-if="room.teamId" @select="toggle('teamRooms')"><Hash/> {{ t('rooms.teamChannels') }}</MenuItem>
            <MenuItem v-if="room.parentId" @select="openParent"><ArrowLeft/> {{ t('rooms.parent') }}</MenuItem>
            <MenuItem v-else-if="room.type !== 'l' && ws.server.discussions !== false && !room.federated" @select="toggle('discussions')"><MessagesSquare/> {{ t('rooms.discussions') }}</MenuItem>
            <MenuItem @select="toggle('mentions')"><AtSign/> {{ t('rooms.mentions') }}</MenuItem>
            <MenuItem v-if="!room.federated" @select="toggle('pinned')"><Pin/> {{ t('rooms.pinned') }}</MenuItem>
            <MenuItem @select="toggle('starred')"><Star/> {{ t('rooms.starred') }}</MenuItem>
            <MenuItem @select="toggle('files')"><Files/> {{ t('rooms.files') }}</MenuItem>
            <MenuItem v-if="room.type !== 'l' && ws.encryption && (room.encrypted || ws.server.encryption?.enabled && room.type !== 'c' && !room.federated)" @select="app.dialog('encryption')"><LockKeyhole/> {{ t('common.encryption') }}</MenuItem>
            <MenuSeparator/>
            <MenuItem v-if="canTranslate" :disabled="!ws.online" @select="translations = true"><Languages/> {{ t('rooms.translation') }}</MenuItem>
            <MenuItem :disabled="!ws.online" @select="toggle('roomNotifications')"><SlidersHorizontal/> {{ t('rooms.roomNotifications') }}</MenuItem>
            <MenuItem :disabled="!ws.online" @select="ws.run(() => ws.rooms.toggle(room!, 'muted'))"><Bell v-if="room.muted"/><BellOff v-else/> {{ room.muted ? t('rooms.unmute') : t('rooms.mute') }}</MenuItem>
            <MenuItem :disabled="!ws.online || ws.rooms.activeReads.has(room.id) || room.encrypted && room.keyState !== 'ready'"
              @select="ws.rooms.read(room, !!room.unread || room.alert)"><CheckCheck v-if="room.unread || room.alert"/><CircleDot v-else/> {{ room.unread || room.alert ? t('rooms.markRead') : t('rooms.markUnread') }}</MenuItem>
            <MenuSeparator v-if="room.type !== 'l'"/>
            <MenuItem v-if="ws.management.canPrune" danger :disabled="!ws.online" @select="toggle('prune')"><Eraser/> {{ t('rooms.prune') }}</MenuItem>
            <MenuItem v-if="ws.management.canLeave(room)" danger :disabled="!ws.online" @select="room.type === 'd' ? app.hideRoom(room) : leaving = true"><LogOut/> {{ room.type === 'd' ? t('rooms.hideChat') : room.teamMain ? t('rooms.leaveTeam') : t('rooms.leaveRoom') }}</MenuItem>
          </Menu>
        </div>
      </header>
      <RoomAnnouncement v-if="room.announcement" :key="'announcement:' + room.id" :text="room.announcement" :ws="ws"/>
      <Timeline :key="room.id" :ws="ws"/>
      <TranslationSettings v-if="translations && canTranslate" :ws="ws" :room="room" @close="translations = false"/>
      <DialogFrame v-if="leaving" :title="room.teamMain ? t('rooms.confirmLeaveTeam') : t('rooms.confirmLeaveRoom')" @close="!submittingLeave && (leaving = false)">
        <div class="stack">
          <p>{{ t('rooms.removedFromList', { room: room.title }) }} {{ room.type === 'p' ? t('rooms.needInvite') : '' }}</p>
          <TeamChannelSelection v-if="room.teamMain" v-model="leaveChannels" :ws="ws" :room="room"
            :user-id="ws.user.id" purpose="leave" :disabled="submittingLeave"/>
          <FormActions destructive :busy="submittingLeave" :disabled="!ws.online" @cancel="leaving = false" @confirm="leave">
            {{ t('rooms.leave') }}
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
        <ActionButton variant="link" v-if="app.ui.compact" @click="app.ui.mobileRoom = false">{{ t('rooms.showRooms') }}</ActionButton>
      </template>
    </div>
    <RoomPanel v-if="room && collection" v-show="ws.state.panel !== 'thread'" :key="room.id + collection" v-model:expanded="expanded" :ws="ws" :panel="collection"/>
    <RoomPanel v-if="room && ws.state.panel === 'thread'" :key="room.id + ':thread:' + ws.state.thread" v-model:expanded="expanded" :ws="ws" panel="thread"/>
  </main>
</template>

<style scoped>
.room-view,.chat { display: flex; min-height: 0; min-width: 0; }
.room-view { position: relative; flex: 1; }
.chat { flex-direction: column; padding-top: var(--safe-top); }
header { padding: 0 calc(var(--gutter) - var(--space-6)) 0 var(--gutter); gap: var(--space-12); }
.channel { width: var(--room-symbol); height: var(--room-symbol); background: var(--fill); color: var(--secondary);
  border-radius: var(--radius-surface); flex-shrink: 0; }
button.channel:hover { background: var(--hover); }
span.channel { display: grid; place-items: center; }
.channel svg { width: var(--icon-lg); height: var(--icon-lg); }
.names .flex { gap: var(--space-6); }
.names .parent { display: flex; align-items: center; gap: var(--space-4); max-width: 100%; min-height: var(--control-mini); }
.names .parent:hover, .names .parent:focus-visible { color: var(--accent-text); text-decoration: underline; }
.names h2 { font-size: var(--text-title); font-weight: var(--weight-bold); }
.names :deep(.favorite) { width: var(--control-mini); height: var(--control-mini); border-radius: var(--radius-inline); }
@media (pointer: coarse) {
  .names :deep(.favorite) { width: var(--control-sm); height: var(--control-sm); }
}
.names :deep(.favorite[aria-pressed=true]), .names :deep(.favorite[aria-pressed=true]:hover:not(:disabled)) { color: var(--favorite); }
.room-tools { display: flex; gap: var(--space-4); align-items: center; flex-shrink: 0; }
.members { gap: var(--space-6); padding: var(--space-6) var(--space-8); min-height: var(--control-sm);
  font-weight: var(--weight-medium); font-size: var(--text-small); color: var(--secondary); }
.members:hover { background: var(--hover); }
.room-tools :deep(.thread-tool) { position: relative; }
.thread-tool i { position: absolute; top: 3px; right: 3px; background: var(--accent); height: 7px; width: 7px;
  border-radius: var(--radius-circle); }
@media (max-width: 1130px) { .room-tools :deep(.pins) { display: none; } }
@media (max-width: 880px) { .members,.channel,span.channel { display: none; } }
@media (max-width: 760px) {
  header { padding: 0 var(--space-8); gap: var(--space-4); }
  .subtitle { font-size: var(--text-time); }
  .names .parent { font-size: var(--text-caption); }
  .names h2 { font-size: var(--text-heading); }
  .room-tools { gap: 0; }
  .room-tools :deep(.icon) { width: 33px; }
}
</style>
