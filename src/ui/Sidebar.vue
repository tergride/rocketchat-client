<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import {
  ArrowDownUp, AtSign, BellOff, ChevronDown, ChevronRight, CircleAlert,
  CircleDot, CloudOff, LogOut, MessageSquarePlus, MoreHorizontal, Orbit, Plus, Search, Settings2, Star, UserPlus, X,
} from '@lucide/vue'
import { app } from '../app/store'
import type { Workspace } from '../app/workspace'
import { draftKey } from '../domain/history'
import type { Room } from '../domain/model'
import { presenceLabel, shortTime } from './format'
import Avatar from './Avatar.vue'
import CountBadge from './CountBadge.vue'
import IconButton from './IconButton.vue'
import Menu from './Menu.vue'
import RoomIcon from './RoomIcon.vue'
import SearchField from './SearchField.vue'
import Spinner from './Spinner.vue'
import UserRow from './UserRow.vue'

const props = defineProps<{ ws: Workspace }>()
const query = ref('')
const unread = ref(false)
const alphabetical = ref(false)
const folded = reactive(new Set<string>())
const multi = computed(() => app.accounts.length > 1)
const groups = computed(() => {
  const match = query.value.toLowerCase().trim().replace(/^[@#]/, '')
  const visible = props.ws.state.rooms.filter(room => {
    if (unread.value && !room.alert && !room.unread && !room.threadUnread.length) return false
    return !match || (room.title + ' ' + room.name).toLowerCase().includes(match)
  }).sort((a, b) => alphabetical.value ? a.title.localeCompare(b.title) : b.lastTime - a.lastTime)
  return [
    { id: 'star', title: 'Избранное', rooms: visible.filter(room => room.favorite) },
    { id: 'teams', title: 'Команды', rooms: visible.filter(room => room.teamMain && !room.favorite) },
    { id: 'channels', title: 'Каналы', rooms: visible.filter(room => room.type !== 'd' && !room.favorite && !room.teamMain && !room.parentId) },
    { id: 'discussions', title: 'Обсуждения', rooms: visible.filter(room => room.parentId && !room.favorite) },
    { id: 'direct', title: 'Личные сообщения', rooms: visible.filter(room => room.type === 'd' && !room.favorite) },
  ].filter(group => group.rooms.length)
})
const profile = computed(() => props.ws.user)
function toggle(id: string) { if (folded.has(id)) folded.delete(id); else folded.add(id) }
function draft(room: Room) { return props.ws.state.drafts.get(draftKey(room.id))?.text }
function open(room: Room) {
  void app.openRoom(room.id)
  if (app.ui.compact) query.value = ''
}
</script>

<template>
  <aside class="sidebar" aria-label="Комнаты">
    <div class="workspace">
      <button class="workspace-name" :disabled="app.ui.compact && !multi" :aria-label="app.ui.compact && multi ? 'Переключить аккаунт' : ws.server.name"
        @click="app.ui.compact ? app.dialog('accounts') : app.settings('accounts')">
        <span class="symbol"><Orbit v-if="ws.demo" /><span v-else>{{ ws.server.name.slice(0, 1).toUpperCase() }}</span></span>
        <span class="grow">
          <span class="name flex"><b class="clip">{{ ws.server.name }}</b><ChevronDown v-if="!app.ui.compact || multi" class="sm"/></span>
          <span class="clip subtitle">{{ ws.demo ? 'Деморежим' : ws.server.url.replace(/^https?:\/\//, '') }}</span>
        </span>
      </button>
      <IconButton label="Новый чат" @click="app.dialog('directory')"><MessageSquarePlus class="lg"/></IconButton>
    </div>
    <div class="lookup">
      <SearchField v-model="query" filter label="Фильтр комнат" placeholder="Найти чат" clear-label="Сбросить фильтр">
        <button class="hint desktop" title="Найти людей и каналы" @click="app.dialog('directory')"><kbd>Ctrl K</kbd></button>
      </SearchField>
      <Menu label="Вид списка комнат">
        <template #trigger><ArrowDownUp/></template>
        <button :aria-pressed="unread" @click="unread = !unread"><CircleDot/>{{ unread ? 'Показать все' : 'Только непрочитанные' }}</button>
        <button @click="alphabetical = !alphabetical"><ArrowDownUp/>{{ alphabetical ? 'Сначала недавние' : 'По алфавиту' }}</button>
      </Menu>
    </div>
    <button v-if="unread" class="reset-filter" @click="unread = false">Непрочитанные <X class="sm" /></button>
    <button v-if="ws.state.connection === 'offline'" class="connection" @click="ws.reconnect()"><CloudOff/> Нет связи · Повторить</button>
    <button v-if="!ws.disk && !ws.demo" class="connection" @click="app.settings('storage')"><CircleAlert/> Без сохранения на устройстве</button>
    <nav class="room-list scroll" aria-label="Список комнат">
      <div v-if="ws.state.busy && !ws.state.rooms.length" class="empty"><Spinner/>Загрузка…</div>
      <template v-else>
        <section v-for="group in groups" :key="group.id" :aria-label="group.title">
          <div class="group">
            <button :aria-expanded="!folded.has(group.id)" @click="toggle(group.id)">
              <ChevronRight v-if="folded.has(group.id)" class="sm"/><ChevronDown v-else class="sm"/>
              {{ group.title }}
            </button>
            <IconButton v-if="group.id === 'teams'" label="Создать команду" @click="app.dialog('team')"><Plus class="sm"/></IconButton>
            <IconButton v-else-if="group.id === 'channels' || group.id === 'direct'"
              :label="group.id === 'channels' ? 'Создать канал' : 'Написать человеку'" @click="app.dialog(group.id === 'channels' ? 'create' : 'directory')"><Plus class="sm"/></IconButton>
          </div>
          <div v-if="!folded.has(group.id) || query">
            <button v-for="room in group.rooms" :key="room.id" class="room" :class="{ current: room.id === ws.state.current, unread: room.unread || room.alert || room.threadUnread.length, direct: room.type === 'd' }"
              :aria-current="room.id === ws.state.current ? 'page' : undefined" :title="room.title" @click="open(room)">
              <Avatar v-if="room.type === 'd'" :ws="ws" :name="room.title" :username="room.peer" :size="app.preferences.showPreviews ? 'list' : 'small'" presence/>
              <span v-else class="room-icon"><RoomIcon :room="room"/></span>
              <span class="grow">
                <span class="row-title"><span class="clip">{{ room.title }}</span><BellOff v-if="room.muted" class="sm"/><span v-if="room.type === 'd' && app.preferences.showPreviews && !room.unread" class="when">{{ shortTime(room.lastTime) }}</span></span>
                <span v-if="draft(room)" class="clip draft"><b>Черновик</b> {{ draft(room) }}</span>
                <span v-else-if="room.type === 'd' && app.preferences.showPreviews && room.lastText" class="clip preview">{{ room.lastText }}</span>
              </span>
              <AtSign v-if="room.mentions || room.threadMentions?.length" class="sm" />
              <CountBadge v-if="room.threadUnread.length" class="thread-count" subtle :count="room.threadUnread.length"
                :aria-label="'Непрочитанных тредов ' + room.threadUnread.length"><MessageSquarePlus class="sm"/></CountBadge>
              <CountBadge v-if="room.unread" :count="room.unread"/>
              <span v-else-if="room.alert && !room.threadUnread.length" class="dot" />
            </button>
          </div>
        </section>
        <div v-if="!groups.length" class="empty">
          <p>{{ unread ? 'Всё прочитано' : query ? 'В ваших комнатах нет совпадений' : 'Здесь появятся ваши чаты' }}</p>
        </div>
        <button v-if="query || !groups.length" class="link lookup-more" @click="app.dialog('directory')"><Search class="sm" /> Найти людей и каналы</button>
      </template>
    </nav>
    <button v-if="ws.state.queue.length" class="pending" @click="app.settings('queue')"><CircleAlert class="sm" /> Исходящие · {{ ws.state.queue.length }}</button>
    <footer>
      <UserRow class="me" title="Изменить статус" :ws="ws" :user="profile" presence
        :detail="profile.statusText || presenceLabel[profile.status ?? 'online']" @click="app.dialog('status')"/>
      <IconButton label="Настройки" @click="app.settings()"><Settings2/></IconButton>
      <Menu label="Меню профиля" above>
        <template #trigger><MoreHorizontal/></template>
        <button @click="app.dialog('status')"><CircleDot/> Изменить статус</button>
        <button @click="app.dialog('login')"><UserPlus/> Добавить аккаунт</button>
        <button @click="app.settings('accounts')"><Star/> Мои аккаунты</button>
        <hr/>
        <button class="danger" @click="app.dialog('logout', ws.key)"><LogOut/> Выйти</button>
      </Menu>
    </footer>
  </aside>
</template>

<style scoped>
.sidebar { width: clamp(278px,24.3vw,330px); min-width: 0; display: flex; flex-direction: column; flex-shrink: 0;
  background: var(--sidebar);
  border-right: var(--border-line); padding-top: var(--safe-top); --badge-bg: var(--sidebar); }
.workspace, footer, .lookup, .group, .row-title { display: flex; align-items: center; }
.workspace { padding: 0 var(--space-16) 0 var(--space-20); gap: var(--space-4); height: var(--header); flex-shrink: 0; }
.workspace-name { flex: 1; min-width: 0; justify-content: flex-start; gap: var(--space-12); text-align: left; }
.workspace-name:disabled { opacity: 1; }
.symbol { display: grid; place-items: center; width: 37px; height: 37px; border-radius: var(--radius-surface);
  color: var(--on-solid); font-size: var(--text-symbol); font-weight: var(--weight-bold);
  flex: none; background: var(--accent); }
.symbol svg { width: 25px; height: 25px; }
.name { gap: var(--space-4); font-size: var(--text-heading); letter-spacing: -.025em; }
.name svg { color: var(--secondary); }
.lookup { padding: var(--space-4) var(--space-14) var(--space-6) var(--space-16); gap: var(--space-6); }
kbd { border: 0; background: var(--fill); font-size: var(--text-micro); line-height: 18px; }
.lookup-more { display: flex; margin: var(--space-14) auto; font-size: var(--text-small); }
.room-list { flex: 1; padding: 0 var(--space-12) var(--space-16) var(--space-12); }
section { margin-top: var(--space-12); }
.group { padding: 0 var(--space-6) var(--space-4) var(--space-8); justify-content: space-between; }
.group button { font-size: var(--text-caption); color: var(--secondary); font-weight: var(--weight-action);
  gap: var(--space-4); min-height: 26px; }
.group .icon { width: 26px; height: 26px; }
.group button:hover { color: var(--ink); }
.room { width: 100%; gap: var(--space-10); min-height: 37px; color: var(--text); justify-content: flex-start;
  padding: var(--space-8) var(--space-12); text-align: left;
  font-size: var(--text-body); font-weight: var(--weight-label); margin-bottom: 1px; border-radius: var(--radius-control); }
.room:hover { background: var(--hover); --badge-bg: var(--hover); }
.room.direct { gap: var(--space-12); padding: var(--space-8) var(--space-12); }
.room-icon { display: grid; place-items: center; width: 19px; flex-shrink: 0; color: var(--secondary); }
.room.current { background: var(--accent-bg); --badge-bg: var(--accent-bg); color: var(--accent-text);
  font-weight: var(--weight-emphasis); }
.room.current .room-icon { color: var(--accent-text); }
.room.unread { font-weight: var(--weight-bold); color: var(--ink); }
.row-title { gap: var(--space-6); }
.when { margin-left: auto; font-size: var(--text-time); font-weight: var(--weight-body); color: var(--muted);
  white-space: nowrap; }
.dot { flex: none; width: 8px; height: 8px; background: var(--accent); border-radius: var(--radius-circle); }
.preview,.draft { font-size: var(--text-caption); font-weight: var(--weight-body); margin-top: var(--space-4);
  color: var(--secondary); }
.draft b { color: var(--danger); font-weight: var(--weight-medium); }
.reset-filter,.pending,.connection { align-self: stretch; margin: var(--space-6) var(--space-16) var(--space-4);
  background: var(--accent-bg); color: var(--accent-text); padding: var(--space-8); font-size: var(--text-caption); }
.connection { background: var(--warn-bg); color: var(--warn); }
footer { margin-top: var(--space-6);
  padding: var(--space-12) var(--space-10) calc(var(--space-12) + var(--safe-bottom)) var(--space-20);
  border-top: var(--border-line); }
.me { width: auto; flex: 1; padding: 0 var(--space-4) 0 0; font-size: var(--text-small); }
@media (max-width: 760px) {
  .sidebar { width: 100%; border: 0; }
  .workspace { padding-left: var(--space-16); }
  .room { min-height: 43px; font-size: var(--text-large); }
  .room.direct { padding-block: var(--space-10); }
  .preview { font-size: var(--text-small); }
}
</style>
