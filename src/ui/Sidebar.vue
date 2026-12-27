<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { ArrowDownUp, AtSign, BellOff, ChevronDown, ChevronRight, CircleAlert, CircleDot, CloudOff, Hash, LoaderCircle, LockKeyhole, LogOut, MessageSquarePlus, MoreHorizontal, Orbit, Plus, Search, Settings2, Star, UserPlus, X } from '@lucide/vue'
import { app } from '../app/store'
import type { Workspace } from '../app/workspace'
import { draftKey } from '../domain/history'
import type { Room } from '../domain/model'
import { presenceLabel, shortTime } from './format'
import Avatar from './Avatar.vue'
import Menu from './Menu.vue'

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
      <button class="icon" title="Новый чат" aria-label="Новый чат" @click="app.dialog('directory')"><MessageSquarePlus class="lg"/></button>
    </div>
    <div class="lookup">
      <div class="filter">
        <Search />
        <input v-model="query" type="search" aria-label="Фильтр комнат" placeholder="Найти чат" @keydown.esc.stop="query = ''" />
        <button v-if="query" class="icon" aria-label="Сбросить фильтр" @click="query = ''"><X class="sm"/></button>
        <button v-else class="hint desktop" title="Найти людей и каналы" @click="app.dialog('directory')"><kbd>Ctrl K</kbd></button>
      </div>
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
      <div v-if="ws.state.busy && !ws.state.rooms.length" class="empty"><LoaderCircle class="spinner" />Загрузка…</div>
      <template v-else>
        <section v-for="group in groups" :key="group.id" :aria-label="group.title">
          <div class="group">
            <button :aria-expanded="!folded.has(group.id)" @click="toggle(group.id)">
              <ChevronRight v-if="folded.has(group.id)" class="sm"/><ChevronDown v-else class="sm"/>
              {{ group.title }}
            </button>
            <button v-if="group.id === 'teams'" class="icon" title="Создать команду" aria-label="Создать команду" @click="app.dialog('team')"><Plus class="sm"/></button>
            <button v-else-if="group.id === 'channels' || group.id === 'direct'" class="icon" :title="group.id === 'channels' ? 'Создать канал' : 'Написать человеку'"
              :aria-label="group.id === 'channels' ? 'Создать канал' : 'Написать человеку'" @click="app.dialog(group.id === 'channels' ? 'create' : 'directory')"><Plus class="sm"/></button>
          </div>
          <div v-if="!folded.has(group.id) || query">
            <button v-for="room in group.rooms" :key="room.id" class="room" :class="{ current: room.id === ws.state.current, unread: room.unread || room.alert || room.threadUnread.length, direct: room.type === 'd' }"
              :aria-current="room.id === ws.state.current ? 'page' : undefined" :title="room.title" @click="open(room)">
              <Avatar v-if="room.type === 'd'" :ws="ws" :name="room.title" :username="room.peer" :size="app.preferences.showPreviews ? 35 : 28" presence/>
              <span v-else class="room-icon"><LockKeyhole v-if="room.type === 'p' || room.encrypted"/><Hash v-else/></span>
              <span class="grow">
                <span class="row-title"><span class="clip">{{ room.title }}</span><BellOff v-if="room.muted" class="sm"/><span v-if="room.type === 'd' && app.preferences.showPreviews && !room.unread" class="when">{{ shortTime(room.lastTime) }}</span></span>
                <span v-if="draft(room)" class="clip draft"><b>Черновик</b> {{ draft(room) }}</span>
                <span v-else-if="room.type === 'd' && app.preferences.showPreviews && room.lastText" class="clip preview">{{ room.lastText }}</span>
              </span>
              <AtSign v-if="room.mentions || room.threadMentions?.length" class="sm" />
              <span v-if="room.threadUnread.length" class="count thread-count" :aria-label="'Непрочитанных тредов ' + room.threadUnread.length"><MessageSquarePlus class="sm"/>{{ room.threadUnread.length > 99 ? '99+' : room.threadUnread.length }}</span>
              <span v-if="room.unread" class="count">{{ room.unread > 99 ? '99+' : room.unread }}</span>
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
      <button class="me" title="Изменить статус" @click="app.dialog('status')">
        <Avatar :ws="ws" :name="profile.name" :username="profile.username" :size="36" presence/>
        <span class="grow"><b class="clip">{{ profile.name }}</b><span class="clip subtitle">{{ profile.statusText || presenceLabel[profile.status ?? 'online'] }}</span></span>
      </button>
      <button class="icon" aria-label="Настройки" title="Настройки" @click="app.settings()"><Settings2/></button>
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
.sidebar { width: clamp(278px,24.3vw,330px); min-width: 0; display: flex; flex-direction: column; flex-shrink: 0; background: var(--sidebar);
  border-right: 1px solid var(--line); padding-top: var(--safe-top); --badge-bg: var(--sidebar); }
.workspace, footer, .lookup, .group, .row-title { display: flex; align-items: center; }
.workspace { padding: 0 16px 0 21px; gap: 5px; height: var(--header); flex-shrink: 0; }
.workspace-name, .me { flex: 1; min-width: 0; justify-content: flex-start; gap: 11px; text-align: left; }
.workspace-name:disabled { opacity: 1; }
.symbol { display: grid; place-items: center; width: 37px; height: 37px; border-radius: 12px; color: white; font-size: 19px; font-weight: 650;
  flex: none; background: var(--accent); }
.symbol svg { width: 25px; height: 25px; }
.name { gap: 5px; font-size: 16px; letter-spacing: -.025em; }
.name svg { color: var(--secondary); }
.subtitle { color: var(--secondary); margin-top: 2px; font-size: 12px; }
.lookup { padding: 4px 14px 6px 17px; gap: 6px; }
.filter { display: flex; min-width: 0; flex: 1; align-items: center; gap: 8px; height: 38px; border: 1px solid var(--line); background: var(--canvas);
  border-radius: 10px; padding: 0 9px 0 11px; color: var(--muted); box-shadow: 0 1px 2px #151e3104; }
.filter:focus-within { border-color: var(--accent-line); box-shadow: 0 0 0 2px var(--accent-bg); }
.filter input { flex: 1; font-size: 13px; color: var(--ink); outline: none; }
.filter svg { width: 16px; height: 16px; }
.filter .icon { width: 22px; height: 25px; }
kbd { border: 0; background: var(--fill); font-size: 10px; line-height: 18px; }
.lookup-more { display: flex; margin: 14px auto; font-size: 13px; }
.room-list { flex: 1; padding: 0 11px 16px 11px; }
section { margin-top: 11px; }
.group { padding: 0 5px 3px 7px; justify-content: space-between; }
.group button { font-size: 12px; color: var(--secondary); font-weight: 585; gap: 5px; min-height: 26px; }
.group .icon { width: 26px; height: 26px; }
.group button:hover { color: var(--ink); }
.room { width: 100%; gap: 10px; min-height: 37px; color: var(--text); justify-content: flex-start; padding: 7px 12px; text-align: left;
  font-size: 14px; font-weight: 470; margin-bottom: 1px; border-radius: 9px; }
.room:hover { background: var(--hover); --badge-bg: var(--hover); }
.room.direct { gap: 11px; padding: 8px 11px; }
.room-icon { display: grid; place-items: center; width: 19px; flex-shrink: 0; color: var(--secondary); }
.room.current { background: var(--accent-bg); --badge-bg: var(--accent-bg); color: var(--accent-text); font-weight: 610; }
.room.current .room-icon { color: var(--accent-text); }
.room.unread { font-weight: 655; color: var(--ink); }
.row-title { gap: 6px; }
.when { margin-left: auto; font-size: 10.5px; font-weight: 450; color: var(--muted); white-space: nowrap; }
.count,.dot { flex: none; background: var(--accent); color: white; border-radius: 16px; padding: 2px 6px; min-width: 19px; line-height: 15px; font-size: 11px; font-weight: 640; text-align: center; }
.thread-count { display: inline-flex; gap: 3px; align-items: center; background: var(--accent-bg); color: var(--accent-text); }
.dot { min-width: 8px; height: 8px; padding: 0; }
.preview,.draft { font-size: 12px; font-weight: 420; margin-top: 3px; color: var(--secondary); }
.draft b { color: var(--danger); font-weight: 550; }
.reset-filter,.pending,.connection { align-self: stretch; margin: 5px 16px 4px; background: var(--accent-bg); color: var(--accent-text); padding: 8px; font-size: 12px; }
.connection { background: var(--warn-bg); color: var(--warn); }
footer { margin-top: 6px; padding: 13px 10px calc(13px + var(--safe-bottom)) 20px; border-top: 1px solid var(--line); }
.me { padding-right: 4px; }
.me b { font-size: 13px; font-weight: 610; }
@media (max-width: 760px) {
  .sidebar { width: 100%; border: 0; }
  .workspace { padding-left: 17px; }
  .room { min-height: 43px; font-size: 15px; }
  .room.direct { padding-block: 10px; }
  .filter { height: 42px; }
  .filter input { font-size: 15px; }
  .preview { font-size: 13px; }
}
</style>
