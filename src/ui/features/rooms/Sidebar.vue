<script setup lang="ts">
import { t, language } from '@/i18n'
import { ActionButton, ContextMenu, CountBadge, Hint, IconButton, Menu, MenuItem, MenuSeparator, Popover, SearchField, Spinner } from '@/ui/components'
import { computed, ref, type ComputedRef } from 'vue'
import {
  Megaphone, ShieldCheck, Headset, CalendarDays, CheckCheck, Layers, List, ListFilter, Keyboard, Users, ArrowDownUp, ArrowLeft, ArrowRight, AtSign, BellOff, ChevronDown, ChevronRight, CircleAlert,
  ChevronsUpDown, CircleDot, CloudOff, LogOut, MessageSquarePlus, MoreHorizontal, Plus, Search, Power, Settings2, Star, UserPlus, UserRound, X,
} from '@lucide/vue'
import { android, device, isTauri } from '@/platform/device'
import { sections } from '@/domain/admin/access'
import { useClient } from '@/ui/composables/useClient'
import type { Workspace } from '@/app/sessions/workspace'
import RoomMenuItems from './RoomMenuItems.vue'
import { byName, groupRooms, hasUnread } from '@/domain/room-list'
import { visibleUnread } from '@/domain/room-tools'
import { draftKey } from '@/domain/history'
import type { Room } from '@/domain/model'
import { presenceLabel, roomExcerpt, shortTime } from '@/ui/shared/format'
import Avatar from '@/ui/shared/Avatar.vue'
import RoomIcon from '@/ui/shared/RoomIcon.vue'
import QuickStatus from '../accounts/QuickStatus.vue'

const app = useClient()

const props = defineProps<{ ws: Workspace }>()
const query = ref('')
const unread = ref(false)
const list = props.ws.settings
const multi = computed(() => app.accounts.length > 1)
const pointing = ref('')
const groups = computed(() => {
  const title = {
    star: t('rooms.favorites'), livechat: t('support.rooms'), teams: t('rooms.teams'), channels: t('rooms.channels'), discussions: t('rooms.discussions'),
    direct: t('rooms.direct'), recent: t('rooms.recent'), unread: t('rooms.unread'), all: t('rooms.rooms'),
  }
  return groupRooms(props.ws.state.rooms, list, language.value, query.value, unread.value)
    .map(group => ({ ...group, title: title[group.id] }))
})
const admin = computed(() => !!props.ws.client.administration && sections(key => props.ws.management.allowed(key), props.ws.server.managePresence).length > 0)
const profile = computed(() => props.ws.user)
function folded(id: string) { return !query.value && list.foldedSections.includes(id) }
function toggle(id: string) {
  list.foldedSections = list.foldedSections.includes(id)
    ? list.foldedSections.filter(item => item !== id) : [...list.foldedSections, id]
}
function toggleOrder() {
  list.alphabetical = !list.alphabetical
  list.sectionOrder = {}
}
function draft(room: Room) { return props.ws.state.drafts.get(draftKey(room.id))?.text }
const previews = new WeakMap<Room, ComputedRef<string>>()
function excerpt(room: Room) {
  if (!app.preferences.showPreviews || !room.lastText) return ''
  let summary = previews.get(room)
  if (!summary) {
    summary = computed(() => roomExcerpt(room, props.ws.user.id, props.ws.account.preferences))
    previews.set(room, summary)
  }
  return summary.value
}
function description(room: Room) {
  return [
    visibleUnread(room) && room.unread ? t('native.unread', { count: room.unread }) : visibleUnread(room) && room.alert && t('rooms.unread'),
    app.preferences.showPreviews && room.lastTime ? shortTime(room.lastTime) : '',
    visibleUnread(room) && room.threadUnread.length ? t('rooms.unreadThreads', { count: room.threadUnread.length }) : '',
    draft(room) || excerpt(room),
  ].filter(Boolean).join(' · ')
}
function open(room: Room) {
  void app.openRoom(room.id)
  if (app.ui.compact) query.value = ''
}
</script>

<template>
  <aside class="sidebar" :aria-label="t('rooms.rooms')">
    <div class="workspace">
      <ActionButton variant="plain" class="workspace-name" :disabled="!multi" :aria-label="multi ? t('rooms.switchAccount') + ' · ' + ws.server.name + ' ' + ws.server.url.replace(/^https?:\/\//, '') : undefined"
        @click="app.dialog('accounts')">
        <span class="symbol" aria-hidden="true" :data-letter="ws.server.name.slice(0, 1).toUpperCase()"/>
        <span class="grow">
          <span class="name flex"><b class="clip">{{ ws.server.name }}</b><ChevronDown v-if="multi" class="sm"/></span>
          <span class="clip subtitle">{{ ws.server.url.replace(/^https?:\/\//, '') }}</span>
        </span>
      </ActionButton>
      <div class="history">
        <IconButton :label="t('rooms.back')" :disabled="!ws.roomHistory.back.length" @click="ws.stepRoom('back')"><ArrowLeft/></IconButton>
        <IconButton :label="t('rooms.forward')" :disabled="!ws.roomHistory.forward.length" @click="ws.stepRoom('forward')"><ArrowRight/></IconButton>
      </div>
      <IconButton v-if="ws.supportSections.length" :disabled="!ws.online"
        class="support" :label="t('support.title')" :aria-description="ws.inquiries.state.count ? t('support.pending', { count: ws.inquiries.state.count }) : undefined"
        @click="app.support()"><Headset/><CountBadge v-if="ws.inquiries.state.count" :count="ws.inquiries.state.count"/></IconButton>
      <IconButton :label="t('rooms.newChat')" @click="app.dialog('directory')"><MessageSquarePlus class="lg"/></IconButton>
    </div>
    <div class="lookup">
      <SearchField v-model="query" filter :label="t('rooms.filter')" :placeholder="t('rooms.findChat')" :clear-label="t('rooms.resetFilter')">
        <Hint :text="t('common.findPeople')">
          <ActionButton variant="plain" class="hint desktop" @click="app.dialog('directory')"><kbd>Ctrl K</kbd></ActionButton>
        </Hint>
      </SearchField>
      <Menu :label="t('rooms.listView')">
        <template #trigger><ArrowDownUp/></template>
        <MenuItem @select="unread = !unread"><CircleDot/>{{ unread ? t('rooms.showAll') : t('rooms.onlyUnread') }}</MenuItem>
        <MenuItem @select="toggleOrder"><ArrowDownUp/>{{ list.alphabetical ? t('rooms.recent') : t('rooms.alphabetical') }}</MenuItem>
        <MenuSeparator/>
        <MenuItem :disabled="list.roomGrouping === 'kind'" @select="list.roomGrouping = 'kind'"><Layers/>{{ t('rooms.byKind') }}</MenuItem>
        <MenuItem :disabled="list.roomGrouping === 'activity'" @select="list.roomGrouping = 'activity'"><ListFilter/>{{ t('rooms.byActivity') }}</MenuItem>
        <MenuItem :disabled="list.roomGrouping === 'all'" @select="list.roomGrouping = 'all'"><List/>{{ t('rooms.singleList') }}</MenuItem>
        <MenuSeparator/>
        <MenuItem :disabled="!ws.online || !ws.state.rooms.some(hasUnread)" @select="app.confirmRead(ws.state.rooms)">
          <CheckCheck/>{{ t('rooms.markAll') }}
        </MenuItem>
      </Menu>
    </div>
    <ActionButton v-if="ws.announcements.entries.length" variant="plain" class="reset-filter" @click="app.dialog('announcements', ws.key)">
      <Megaphone class="sm"/><span class="clip">{{ t('integrations.announcements') }}</span><CountBadge :count="ws.announcements.entries.length"/>
    </ActionButton>
    <ActionButton variant="plain" v-if="unread" class="reset-filter" @click="unread = false">{{ t('rooms.unread') }} <X class="sm" /></ActionButton>
    <ActionButton variant="plain" v-if="ws.state.connection === 'offline'" class="connection" @click="ws.reconnect()"><CloudOff/> {{ t('rooms.reconnect') }}</ActionButton>
    <div v-if="!ws.disk" class="connection flex" role="status"><CircleAlert/> {{ t('rooms.temporary') }}</div>
    <nav class="room-list scroll" :aria-label="t('rooms.list')">
      <div v-if="ws.state.busy && !ws.state.rooms.length" class="empty"><Spinner/>{{ t('common.loading') }}</div>
      <template v-else>
        <section v-for="group in groups" :key="group.id" :aria-label="group.title">
          <div class="group">
            <ActionButton class="group-title" variant="plain" :aria-expanded="!folded(group.id)" @click="toggle(group.id)">
              <ChevronRight class="sm caret"/>
              {{ group.title }}
            </ActionButton>
            <Menu :label="t('rooms.sectionActions', { title: group.title })">
              <template #trigger><MoreHorizontal class="sm"/></template>
              <MenuItem @select="list.sectionOrder[group.id] = byName(list, group.id) ? 'recent' : 'name'">
                <ArrowDownUp/>{{ byName(list, group.id) ? t('rooms.recent') : t('rooms.alphabetical') }}
              </MenuItem>
              <MenuItem :disabled="!ws.online || !group.rooms.some(hasUnread)" @select="app.confirmRead(group.rooms)">
                <CheckCheck/>{{ t('rooms.readSection') }}
              </MenuItem>
            </Menu>
            <IconButton v-if="group.id === 'teams' && ws.management.allowed('create-team', undefined, true)" :label="t('rooms.createTeam')" @click="app.dialog('team')"><Plus class="sm"/></IconButton>
            <IconButton v-else-if="group.id === 'channels' && (ws.management.allowed('create-c', undefined, true) || ws.management.allowed('create-p', undefined, true)) ||
              group.id === 'direct' && ws.management.allowed('create-d', undefined, true)"
              :label="group.id === 'channels' ? t('rooms.createChannel') : t('rooms.write')" @click="app.dialog(group.id === 'channels' ? 'create' : 'directory')"><Plus class="sm"/></IconButton>
          </div>
          <div v-if="!folded(group.id)">
            <ContextMenu v-for="room in group.rooms" :key="room.id" :label="t('rooms.roomActions', { name: room.title })">
              <template #menu><RoomMenuItems :ws="ws" :room="room"/></template>
              <div class="room" @pointerenter="pointing = room.id" @focusin="pointing = room.id" :class="{ current: room.id === ws.state.current, unread: visibleUnread(room) > 0, direct: room.type === 'd' }">
                <Users v-if="room.directMembers" class="lg"/>
                <Avatar v-else-if="room.type === 'd' && ws.account.preferences.sidebarDisplayAvatar" :ws="ws" :name="room.title" :username="room.peer" :size="app.preferences.showPreviews ? 'list' : 'small'" presence/>
                <Avatar v-else-if="room.avatarTag && ws.account.preferences.sidebarDisplayAvatar" :ws="ws" :name="room.title" :room-id="room.id" :tag="room.avatarTag"
                  :size="app.preferences.showPreviews ? 'list' : 'small'" square/>
                <span v-else class="room-icon"><RoomIcon :room="room"/></span>
                <span class="grow">
                  <span class="row-title">
                    <Hint :text="room.title">
                      <ActionButton variant="plain" class="room-target" :aria-description="description(room)"
                        :aria-current="room.id === ws.state.current ? 'page' : undefined" @click="open(room)">
                        <span class="clip">{{ room.title }}</span>
                      </ActionButton>
                    </Hint>
                    <BellOff v-if="room.muted" class="sm"/>
                    <span v-if="app.preferences.showPreviews && room.lastTime && (!room.unread || !visibleUnread(room))" class="when">{{ shortTime(room.lastTime) }}</span>
                  </span>
                  <span v-if="draft(room)" class="clip draft"><b>{{ t('rooms.draft') }}</b> {{ draft(room) }}</span>
                  <span v-else-if="app.preferences.showPreviews && room.lastText" class="clip preview">{{ excerpt(room) }}</span>
                </span>
                <AtSign v-if="room.notifications?.mentions !== false && (room.mentions || room.threadMentions?.length)" class="sm" />
                <CountBadge v-if="visibleUnread(room) && room.threadUnread.length" class="thread-count" subtle :count="room.threadUnread.length"
                  :aria-label="t('rooms.unreadThreads', { count: room.threadUnread.length })"><MessageSquarePlus class="sm"/></CountBadge>
                <CountBadge v-if="visibleUnread(room) && room.unread" :count="room.unread"/>
                <span v-else-if="visibleUnread(room) && room.alert && !room.threadUnread.length" class="dot" />
                <Menu v-if="pointing === room.id && !app.ui.compact" trigger-class="icon room-more" :label="t('rooms.roomActions', { name: room.title })">
                  <template #trigger><MoreHorizontal class="sm"/></template>
                  <RoomMenuItems :ws="ws" :room="room"/>
                </Menu>
              </div>
            </ContextMenu>
          </div>
        </section>
        <div v-if="!groups.length" class="empty">
          <p>{{ unread ? t('rooms.caughtUp') : query ? t('rooms.noRooms') : t('rooms.emptyList') }}</p>
        </div>
        <ActionButton variant="link" v-if="query || !groups.length" class="lookup-more" @click="app.dialog('directory')"><Search class="sm" /> {{ t('common.findPeople') }}</ActionButton>
      </template>
    </nav>
    <div v-if="ws.state.queue.length" class="pending flex" role="status"><CircleAlert class="sm" /> {{ t('rooms.outbox', { count: ws.state.queue.length }) }}</div>
    <footer>
      <Popover :label="t('rooms.changeStatus')" above align="left" trigger-class="list-entry me" :sheet="app.ui.compact"
        include-trigger-text>
        <template #trigger>
          <Avatar aria-hidden="true" :ws="ws" :name="profile.name" :username="profile.username" presence/>
          <span class="grow">
            <b class="clip">{{ profile.name }}</b>
            <span class="help clip">{{ profile.statusText || presenceLabel[profile.status ?? 'online'] }}</span>
          </span>
          <ChevronsUpDown class="sm"/>
        </template>
        <template #default="{ close }"><QuickStatus :ws="ws" @close="close"/></template>
      </Popover>
      <Menu :label="t('rooms.profileMenu')" above>
        <template #trigger><MoreHorizontal/></template>
        <MenuItem @select="app.dialog('profile')"><UserRound/> {{ t('accounts.myProfile') }}</MenuItem>
        <MenuItem v-if="admin" @select="app.dialog('admin', ws.key)"><ShieldCheck/> {{ t('admin.title') }}</MenuItem>
        <MenuItem v-if="ws.client.calendar" @select="app.dialog('calendar', ws.key)">
          <CalendarDays/> {{ t('integrations.calendar') }} <span v-if="ws.state.reminder" class="help">{{ t('integrations.attention') }}</span>
        </MenuItem>
        <MenuItem @select="app.dialog('login')"><UserPlus/> {{ t('common.addAccount') }}</MenuItem>
        <MenuItem v-if="multi" @select="app.dialog('accounts')"><Star/> {{ t('common.switchAccount') }}</MenuItem>
        <MenuItem v-if="!android" @select="app.dialog('shortcuts')"><Keyboard/> {{ t('common.shortcuts') }}</MenuItem>
        <MenuItem @select="app.settings()"><Settings2/> {{ t('common.settings') }}</MenuItem>
        <MenuSeparator/>
        <MenuItem danger @select="app.dialog('logout', ws.key)"><LogOut/> {{ t('common.signOut') }}</MenuItem>
        <MenuItem v-if="isTauri() && !android" @select="app.attempt(device.quit)"><Power/> {{ t('native.quit') }}</MenuItem>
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
.history { display: flex; flex: none; }
.history :deep(.icon) { width: var(--control-sm); }
.workspace-name:disabled { opacity: 1; }
.support { position: relative; }
.support > :last-child:not(:first-child) { position: absolute; left: 52%; bottom: 60%; }
.symbol::before { content: attr(data-letter); }
.symbol { display: grid; place-items: center; width: 37px; height: 37px; border-radius: var(--radius-surface);
  color: var(--on-solid); font-size: var(--text-symbol); font-weight: var(--weight-bold);
  flex: none; background: var(--accent); }
.name { gap: var(--space-4); font-size: var(--text-heading); letter-spacing: -.025em; }
.name svg { color: var(--secondary); }
.lookup { padding: var(--space-4) var(--space-14) var(--space-6) var(--space-16); gap: var(--space-6); }
.lookup .hint { align-self: stretch; min-height: var(--target-inline); }
kbd { border: 0; background: var(--fill); font-size: var(--text-micro); line-height: 18px; }
.lookup-more { display: flex; margin: var(--space-14) auto; font-size: var(--text-small); }
.room-list { flex: 1; padding: 0 var(--space-12) var(--space-16) var(--space-12); }
section { margin-top: var(--space-12); }
.group { padding: 0 var(--space-6) var(--space-4) var(--space-8); justify-content: space-between; }
.group .group-title { margin-right: auto; min-width: 0; }
.group button { font-size: var(--text-caption); color: var(--secondary); font-weight: var(--weight-action);
  gap: var(--space-4); min-height: 26px; }
.group :deep(.icon) { width: var(--control-mini); height: var(--control-mini); }
.caret { transition: transform var(--duration-appear) var(--ease-out); }
.group [aria-expanded=true] .caret { transform: rotate(90deg); }
.group button:hover { color: var(--ink); }
.room-target { min-width: min(100%, var(--target-inline)); min-height: var(--target-inline); justify-content: flex-start;
  margin-block: calc(-1 * var(--space-2)); text-align: left; }
.room-target::after { content: ""; position: absolute; inset: 0; }
.room-target:focus-visible { outline: none; }
.room:has(.room-target:focus-visible) { outline: var(--focus-outline); outline-offset: -2px; }
.room { position: relative; display: flex; align-items: center; width: 100%; gap: var(--space-10); min-height: 37px; color: var(--text); justify-content: flex-start;
  padding: var(--space-8) var(--space-12); text-align: left;
  font-size: var(--text-body); font-weight: var(--weight-label); margin-bottom: 1px; border-radius: var(--radius-control); }
.room :deep(.room-more) { position: absolute; right: var(--space-6); top: 50%; transform: translateY(-50%);
  background: var(--badge-bg, var(--canvas)); border: var(--border-line); }
.room:not(:hover,:focus-within) :deep(.room-more:not([aria-expanded=true])) { opacity: 0; pointer-events: none; }
.room:hover { background: var(--hover); --badge-bg: var(--hover); }
.room.direct { gap: var(--space-12); padding: var(--space-8) var(--space-12); }
.room:has(.room-more):is(:hover, :focus-within), .room:has(.room-more[aria-expanded=true]) {
  padding-inline-end: calc(var(--icon-button) + var(--space-12));
}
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
.current .when { color: var(--secondary); }
.current .draft b { color: var(--draft-selected); }
.draft b { color: var(--danger); font-weight: var(--weight-medium); }
.reset-filter,.pending,.connection { align-self: stretch; margin: var(--space-6) var(--space-16) var(--space-4);
  background: var(--accent-bg); color: var(--accent-text); padding: var(--space-8); font-size: var(--text-caption); }
.connection { background: var(--warn-bg); color: var(--warn); }
footer { margin-top: var(--space-6);
  padding: var(--space-12) var(--space-10) calc(var(--space-12) + var(--safe-bottom)) var(--space-20);
  border-top: var(--border-line); }
footer :deep(.me) { width: auto; flex: 1; padding: 0 var(--space-4) 0 0; font-size: var(--text-small); }
@media (max-width: 760px) {
  .sidebar { width: 100%; border: 0; }
  .workspace { padding-left: var(--space-16); }
  .room { min-height: 43px; font-size: var(--text-large); }
  .room.direct { padding-block: var(--space-10); }
  .preview { font-size: var(--text-small); }
}
</style>
