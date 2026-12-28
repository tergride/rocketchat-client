<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  ArrowLeft, Bell, BellOff, CheckCheck, CircleDot, Ellipsis, Files, Hash,
  LockKeyhole, LogOut, MessagesSquare, Pin, Search, Star, Users,
} from '@lucide/vue'
import { app } from '../app/store'
import type { Panel, Workspace } from '../app/workspace'
import { participants, presenceLabel } from './format'
import ActionButton from './ActionButton.vue'
import Avatar from './Avatar.vue'
import DialogFrame from './DialogFrame.vue'
import FormActions from './FormActions.vue'
import IconButton from './IconButton.vue'
import Menu from './Menu.vue'
import RoomIcon from './RoomIcon.vue'
import RoomPanel from './RoomPanel.vue'
import Spinner from './Spinner.vue'
import Timeline from './Timeline.vue'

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
    ? active : area.value?.querySelector<HTMLElement>('[aria-haspopup="true"][aria-expanded="true"]') ?? undefined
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
  if (r.parentId) return 'Обсуждение · ' + (ws.findRoom(r.parentId)?.title || r.topic || 'Исходная комната')
  if (r.teamMain) return r.type === 'p' ? 'Закрытая команда' : 'Открытая команда'
  if (r.teamId) {
    const team = ws.state.rooms.find(other => other.teamMain && other.teamId === r.teamId)
    if (team) return 'Команда · ' + team.title
  }
  if (r.type === 'd') {
    const person = ws.state.profiles.get(r.peer ?? '')
    return person?.statusText || (person?.status ? presenceLabel[person.status] : '@' + (r.peer ?? r.name))
  }
  return r.topic || (r.type === 'p' ? 'Закрытый канал' : 'Открытый канал')
})
function toggle(panel: Panel) {
  if (ws.state.panel === panel) ws.closePanel()
  else { ws.closePanel(); ws.state.panel = panel }
}
async function leave() {
  const current = room.value
  if (!current) return
  await ws.run(async () => {
    await ws.client.leave(current)
    await ws.refreshRooms()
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
        <IconButton v-if="app.ui.compact" label="К списку комнат" @click="app.ui.mobileRoom = false"><ArrowLeft class="lg"/></IconButton>
        <Avatar v-if="room.type === 'd'" :ws="ws" :name="room.title" :username="room.peer" presence/>
        <button v-else class="channel" title="Участники комнаты" aria-label="Участники комнаты" @click="toggle('members')">
          <RoomIcon :room="room"/>
        </button>
        <div class="grow names">
          <div class="flex">
            <h2 class="clip">{{ room.title }}</h2>
            <IconButton class="favorite" :aria-pressed="room.favorite"
              :label="room.favorite ? 'Убрать из избранного' : 'В избранное'" :disabled="!ws.online" @click="ws.run(() => ws.toggle(room!, 'favorite'))">
              <Star class="sm" :fill="room.favorite ? 'currentColor' : 'none'" />
            </IconButton>
          </div>
          <div class="subtitle clip" :title="summary">{{ summary }}</div>
        </div>
        <div class="room-tools">
          <button v-if="room.type !== 'd'" class="members" :title="participants(room.members)" aria-label="Участники" @click="toggle('members')"><Users/><span>{{ room.members || '' }}</span></button>
          <IconButton v-if="ws.server.threads" class="thread-tool" :aria-pressed="ws.state.panel === 'threads'" label="Треды" @click="toggle('threads')"><MessagesSquare/><i v-if="room.threadUnread.length"/></IconButton>
          <IconButton class="pins" :aria-pressed="ws.state.panel === 'pinned'" label="Закреплённые" @click="toggle('pinned')"><Pin/></IconButton>
          <IconButton label="Поиск в комнате" :aria-pressed="ws.state.panel === 'search'" :disabled="room.encrypted" @click="toggle('search')"><Search class="lg"/></IconButton>
          <Menu label="Меню комнаты">
            <template #trigger><Ellipsis class="lg"/></template>
            <button @click="toggle('members')"><Users/> Участники</button>
            <button v-if="ws.server.threads" @click="toggle('threads')"><MessagesSquare/> Треды</button>
            <button v-if="room.teamId" @click="toggle('teamRooms')"><Hash/> Каналы команды</button>
            <button v-if="room.parentId" @click="ws.run(() => ws.navigate(room!.parentId!))"><ArrowLeft/> Исходная комната</button>
            <button v-else-if="ws.server.discussions !== false && !room.federated" @click="toggle('discussions')"><MessagesSquare/> Обсуждения</button>
            <button @click="toggle('pinned')"><Pin/> Закреплённые</button>
            <button @click="toggle('starred')"><Star/> Сохранённые</button>
            <button @click="toggle('files')"><Files/> Файлы</button>
            <button v-if="ws.client.encryption && (room.encrypted || ws.server.encryption?.enabled && room.type !== 'c' && !room.federated)" @click="app.dialog('encryption')"><LockKeyhole/> Сквозное шифрование</button>
            <hr/>
            <button :disabled="!ws.online" @click="ws.run(() => ws.toggle(room!, 'muted'))"><Bell v-if="room.muted"/><BellOff v-else/> {{ room.muted ? 'Включить уведомления' : 'Без уведомлений' }}</button>
            <button :disabled="!ws.online || ws.activeReads.has(room.id) || room.encrypted && room.keyState !== 'ready'"
              @click="ws.read(room, !!room.unread || room.alert)"><CheckCheck v-if="room.unread || room.alert"/><CircleDot v-else/> {{ room.unread || room.alert ? 'Отметить прочитанным' : 'Отметить непрочитанным' }}</button>
            <hr/>
            <button class="danger" :disabled="!ws.online" @click="leaving = true"><LogOut/> {{ room.type === 'd' ? 'Скрыть диалог' : room.teamMain ? 'Покинуть команду' : 'Покинуть комнату' }}</button>
          </Menu>
        </div>
      </header>
      <Timeline :key="room.id" :ws="ws"/>
      <DialogFrame v-if="leaving" :title="room.type === 'd' ? 'Скрыть диалог?' : room.teamMain ? 'Покинуть команду?' : 'Покинуть комнату?'" @close="leaving = false">
        <div class="stack">
          <p>«{{ room.title }}» исчезнет из списка комнат. {{ room.type === 'p' ? 'Чтобы вернуться, понадобится новое приглашение.' : '' }}</p>
          <FormActions destructive @cancel="leaving = false" @confirm="leave">
            {{ room.type === 'd' ? 'Скрыть' : 'Покинуть' }}
          </FormActions>
        </div>
      </DialogFrame>
    </div>
    <div v-else class="empty">
      <Spinner v-if="ws.state.busy" label="Загрузка комнаты"/>
      <template v-else>
        <div class="pictogram"><MessagesSquare/></div>
        <h2>{{ ws.online ? 'Начните общение' : 'Нет связи с сервером' }}</h2>
        <ActionButton v-if="ws.online" variant="primary" @click="app.dialog('directory')">Найти людей и каналы</ActionButton>
        <ActionButton v-else variant="primary" @click="ws.reconnect()">Повторить</ActionButton>
        <button v-if="app.ui.compact" class="link" @click="app.ui.mobileRoom = false">К комнатам</button>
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
.channel { width: 39px; height: 39px; background: var(--fill); color: var(--secondary);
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
