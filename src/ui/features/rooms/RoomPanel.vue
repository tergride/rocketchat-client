<script setup lang="ts">
import { concealSpoilers } from '@/domain/spoilers'
import { t } from '@/i18n'
import { ActionButton, ChoiceGroup, IconButton, Notice, SearchField, SelectField, Spinner } from '@/ui/components'
import { computed, defineAsyncComponent, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { ArrowLeft, Hash, Maximize2, Minimize2, MessageSquare, Plus, SlidersHorizontal, UserPlus, X } from '@lucide/vue'
import { useClient } from '@/ui/composables/useClient'
import type { Panel, Workspace } from '@/app/sessions/workspace'
import { collectRemovedFiles } from '@/domain/gallery'
import { preview } from '@/domain/history'
import { parseSearch } from '@/domain/search'
import type { Attachment, FileFilter, Message, RelatedRoom, ThreadFilter, User } from '@/domain/model'
import type { MemberGroup } from '@/domain/members'
import { problem } from '@/domain/errors'
import { mediaNames, previewLabel, replies, roleLabel, shortTime } from '@/ui/shared/format'
import HighlightText from '@/ui/shared/HighlightText.vue'
import ResultActions from '../messages/ResultActions.vue'
import Avatar from '@/ui/shared/Avatar.vue'
import RoomEntry from './RoomEntry.vue'
import ThreadBadge from '../messages/ThreadBadge.vue'
import ThreadFollowButton from '../messages/ThreadFollowButton.vue'
import Timeline from '../messages/Timeline.vue'
import UserRow from '@/ui/shared/UserRow.vue'

const SearchFilters = defineAsyncComponent(() => import('./SearchFilters.vue'))
const RoomInfo = defineAsyncComponent(() => import('./RoomInfo.vue'))
const RoomNotifications = defineAsyncComponent(() => import('./RoomNotifications.vue'))
const RoomPrune = defineAsyncComponent(() => import('./RoomPrune.vue'))
const TeamChannels = defineAsyncComponent(() => import('./TeamChannels.vue'))
const RoomFile = defineAsyncComponent(() => import('./RoomFile.vue'))

const app = useClient()
const expanded = defineModel<boolean>('expanded', { default: false })

const props = defineProps<{ ws: Workspace; panel: Panel }>()
const { ws, panel } = props
const titles = computed(() => ({
  info: t('rooms.info'), roomNotifications: t('rooms.roomNotifications'), prune: t('rooms.prune'),
  mentions: t('rooms.mentions'), search: t('rooms.search'), pinned: t('rooms.pinned'), starred: t('rooms.starred'), threads: t('rooms.threads'), files: t('rooms.files'), members: t('rooms.members'), thread: t('rooms.thread'), teamRooms: t('rooms.teamChannels'), discussions: t('rooms.discussions') }))
const filters = computed(() => [
  { id: 'all', label: t('rooms.all') }, { id: 'following', label: t('rooms.following') }, { id: 'unread', label: t('rooms.unread') },
] as const)
const current = ws.state.current
const room = computed(() => ws.findRoom(current)!)
const query = ref('')
const filtersOpen = ref(false)
const highlight = computed(() => panel === 'search' ? parseSearch(query.value).text : query.value.trim())
const filter = ref<ThreadFilter>(ws.settings.threadFilter)
const publicSearch = ref(false)
const group = ref<MemberGroup>('all')
const memberOptions = computed<{ value: MemberGroup; label: string }[]>(() => {
  const values: { value: MemberGroup; label: string }[] = [
    { value: 'all', label: t('rooms.all') }, { value: 'online', label: t('rooms.onlineMembers') },
  ]
  if (room.value.type !== 'd') {
    values.push({ value: 'roles', label: t('rooms.byRole') })
    if (!room.value.federated && !room.value.abac && ws.management.allowed('ban-user', room.value)) {
      values.push({ value: 'banned', label: t('rooms.banned') })
    }
  }
  return values
})
const fileGroup = ref<FileFilter>('all')
const fileOptions = computed(() => [
  { value: 'all', label: t('rooms.all') }, { value: 'image', label: mediaNames.value.image },
  { value: 'video', label: mediaNames.value.video }, { value: 'audio', label: mediaNames.value.audio },
  { value: 'text', label: t('rooms.textFiles') }, { value: 'application', label: t('rooms.documents') },
] as const)
const queryLabel = computed(() => ({
  members: t('rooms.searchMembers'), search: t('rooms.searchMessages'), threads: t('rooms.searchThreads'), files: t('rooms.searchFiles'),
  discussions: t('rooms.searchDiscussions'), teamRooms: t('rooms.searchChannels'),
} as Partial<Record<Panel, string>>)[panel])
const ids = ref<string[]>([])
const members = ref<User[]>([])
const shownMembers = computed(() => group.value !== 'banned' ? members.value :
  members.value.filter(person => match(person.username) || match(person.name)))
const files = ref<Attachment[]>([])
const related = ref<RelatedRoom[]>([])
const match = (text: string) => text.toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase())
const shownRooms = computed(() => related.value.filter(target => match(target.title)))
const shownFiles = computed(() => files.value.filter(file => match(file.name) &&
  (fileGroup.value === 'all' || file.type.split('/')[0] === fileGroup.value || file.kind === fileGroup.value)))
const team = computed(() => ws.state.rooms.find(r => r.teamMain && r.teamId === room.value?.teamId))
const canCreate = computed(() => {
  if (!ws.online || room.value.archived) return false
  if (panel === 'discussions') return !ws.server.readOnly && !room.value.readOnly && !room.value.federated && !room.value.parentId &&
    ws.server.discussions !== false && ws.management.allowed('start-discussion', room.value, true)
  return !!team.value && (ws.management.allowed('create-team-channel', team.value, true) ||
    ws.management.allowed('create-team-group', team.value, true))
})
const busy = ref(false)
const more = ref(false)
const error = ref('')
const items = computed(() => {
  const values = new Map(ws.messages.map(m => [m.id, m]))
  return ids.value.flatMap(id => values.get(id) ?? []).filter(m =>
    panel === 'pinned' ? m.pinned : panel === 'starred' ? m.starred :
      panel !== 'threads' || (filter.value !== 'following' || m.following) && (!query.value || match(m.text)))
})
function excerpt(message: Message) {
  const pattern = highlight.value
  const body = message.encrypted && !message.unlocked ? '' : concealSpoilers(message.text)
  const at = pattern ? body.toLocaleLowerCase().indexOf(pattern.toLocaleLowerCase()) : -1
  if (at < 0) return message.encrypted && message.unlocked && body ? body.slice(0, 180) : previewLabel(preview(message))
  const start = Math.max(0, at - 60)
  const end = Math.max(start + 180, at + pattern.length)
  return (start ? '…' : '') + body.slice(start, end) + (end < body.length ? '…' : '')
}
let generation = 0
let offset = 0
let timer: ReturnType<typeof setTimeout> | undefined

const removedFiles = new Set<string>()
const available = (file: Attachment) => !file.id || !removedFiles.has(file.id)
if (panel === 'files') watch(() => ws.feeds.get(current), (messages, previous) => {
  const before = removedFiles.size
  collectRemovedFiles(removedFiles, messages, previous)
  if (before === removedFiles.size) return
  const kept = files.value.filter(available)
  offset = Math.max(0, offset - (files.value.length - kept.length))
  files.value = kept
}, { immediate: true })

function removed(file: Attachment) {
  if (!file.id || removedFiles.has(file.id)) return
  removedFiles.add(file.id)
  files.value = files.value.filter(available)
  offset = Math.max(0, offset - 1)
}

async function load(reset = false) {
  if (panel === 'thread' || panel === 'info' || panel === 'roomNotifications' || panel === 'prune') return
  const stamp = ++generation
  if (reset) {
    ids.value = []
    members.value = []
    files.value = []
    related.value = []
    more.value = false
    offset = 0
  }
  error.value = ''
  if (panel === 'search' && !query.value.trim()) { busy.value = false; return }
  busy.value = true
  try {
    if (panel === 'discussions' || panel === 'teamRooms') {
      if (!ws.online) {
        related.value = ws.state.rooms.filter(item => item.id !== current && (panel === 'discussions'
          ? item.parentId === current : item.teamId === room.value.teamId && !item.teamMain))
          .map(item => ({ id: item.id, title: item.title, privateRoom: item.type === 'p', encrypted: item.encrypted }))
        return
      }
      const result = await ws.rooms.related(room.value, panel, offset, query.value.trim())
      if (stamp !== generation) return
      related.value.push(...result.rooms)
      offset += result.count
      more.value = result.more
    } else if (panel === 'members') {
      const result = await ws.rooms.members(room.value, offset, { group: group.value, query: query.value.trim() })
      if (stamp !== generation) return
      const byId = new Map(members.value.map(person => [person.id, person]))
      for (const person of result.members) {
        byId.set(person.id, person)
        ws.state.profiles.set(person.username, person)
      }
      members.value = [...byId.values()]
      offset += result.members.length
      more.value = result.more
    } else if (panel === 'files') {
      if (!ws.online) {
        await ws.feeds.includeCached(current, item => !!item.attachments.length)
        if (stamp !== generation || !room.value || current !== ws.state.current) return
      }
      const result = ws.online ? await ws.rooms.files(room.value, offset, query.value.trim(), fileGroup.value) :
        { files: ws.messages.flatMap(m => m.attachments), count: 0, more: false }
      if (stamp !== generation) return
      const kept = result.files.filter(available)
      files.value.push(...kept)
      offset += Math.max(0, result.count - (result.files.length - kept.length))
      more.value = result.more
    } else {
      const result = await ws.actions.list(panel, filter.value, query.value.trim(), offset, publicSearch.value)
      if (stamp !== generation) return
      ids.value = [...new Set([...ids.value, ...result.messages.map(m => m.id)])]
      offset += result.count ?? result.messages.length
      more.value = result.more
    }
  } catch (e) {
    if (stamp === generation) {
      error.value = t(problem(e).key)
      ws.error(e, true)
    }
  } finally { if (stamp === generation) busy.value = false }
}
async function dm(person: User) {
  if (person.id === ws.user.id || !ws.online) return
  await ws.run(async () => { await ws.rooms.enter({ username: person.username }, () => ws === app.active && ws.state.panel === 'members') })
}
function searchPublic() {
  clearTimeout(timer)
  publicSearch.value = true
  void load(true)
}
watch([query, fileGroup, group], () => {
  publicSearch.value = false
  if (panel === 'members') members.value = []
  generation++
  clearTimeout(timer)
  ids.value = []
  error.value = ''
  more.value = false
  busy.value = !!query.value.trim()
  timer = setTimeout(() => { timer = undefined; void load(true) }, 330)
})
watch(filter, value => {
  clearTimeout(timer)
  ws.settings.threadFilter = value
  void load(true)
})
watch(() => room.value?.threadUnread.join(','), () => {
  if (panel === 'threads' && filter.value === 'unread') void load(true)
})
if (panel === 'members') {
  watch(() => room.value?.members, () => { if (!timer && room.value) void load(true) })
  watch(() => app.ui.dialog, (dialog, previous) => {
    if (!dialog && previous === 'person' && group.value !== 'all') void load(true)
  })
}
onMounted(() => { void load(true) })
onBeforeUnmount(() => { generation++; clearTimeout(timer) })
</script>

<template>
  <aside class="panel" :class="{ expanded }" :aria-label="titles[panel]">
    <header class="section-header">
      <IconButton v-if="app.ui.compact" :label="ws.state.previousPanel ? t('rooms.backToList') : t('rooms.backToRoom')" @click="ws.threads.backPanel()"><ArrowLeft class="lg"/></IconButton>
      <h3 class="grow">{{ titles[panel] }}</h3>
      <IconButton v-if="panel === 'thread' && ws.root" :label="t('rooms.toParent')" @click="ws.jump(ws.root!)"><Hash/></IconButton>
      <ThreadFollowButton v-if="panel === 'thread' && ws.root" :ws="ws" :root="ws.root" icon-only/>
      <IconButton v-if="panel === 'members' && (ws.management.canInvite(room) || ws.management.canInviteLink(room))" :label="t('rooms.invite')" @click="app.dialog('invite')"><UserPlus/></IconButton>
      <IconButton v-if="!app.ui.compact" :label="expanded ? t('rooms.narrowPanel') : t('rooms.widenPanel')" @click="expanded = !expanded">
        <Minimize2 v-if="expanded"/><Maximize2 v-else/>
      </IconButton>
      <IconButton v-if="!app.ui.compact" :label="t('common.closePanel')" @click="ws.threads.closePanel()"><X/></IconButton>
    </header>
    <Timeline v-if="panel === 'thread'" :key="ws.state.thread" :ws="ws" :thread="ws.state.thread"/>
    <section v-else-if="panel === 'info' || panel === 'roomNotifications' || panel === 'prune'" class="scroll">
      <RoomInfo v-if="panel === 'info'" :ws="ws" :room="room" @open="ws.state.panel = $event"/>
      <RoomNotifications v-else-if="panel === 'roomNotifications'" :ws="ws" :room="room"/>
      <RoomPrune v-else :ws="ws" :room="room"/>
    </section>
    <section v-else class="scroll">
      <div v-if="queryLabel" class="filters">
        <div class="flex">
          <SearchField v-model="query" class="grow" :label="queryLabel" :clear-label="t('rooms.clearSearch')" :autofocus="panel === 'search'"/>
          <IconButton v-if="panel === 'search'" :label="t('rooms.searchFilters')" :class="{ applied: highlight !== query.trim() }"
            aria-haspopup="dialog" @click="filtersOpen = true"><SlidersHorizontal/></IconButton>
        </div>
        <SearchFilters v-if="filtersOpen" v-model="query" @close="filtersOpen = false"/>
        <SelectField v-if="panel === 'members'" v-model="group" :label="t('rooms.memberList')" :options="memberOptions"/>
        <SelectField v-if="panel === 'files'" v-model="fileGroup" :label="t('rooms.fileKind')" :options="fileOptions"/>
      </div>
      <Notice v-if="panel === 'search' && room.encrypted" class="search-hint">
        {{ publicSearch ? t('rooms.openSearch') : t('rooms.localSearch') }}
        <ActionButton v-if="!publicSearch && ws.online && query.trim()" variant="link" @click="searchPublic">{{ t('rooms.publicSearch') }}</ActionButton>
        <ActionButton v-if="publicSearch" variant="link" @click="publicSearch = false; load(true)">{{ t('rooms.onDevice') }}</ActionButton>
      </Notice>
      <ChoiceGroup v-if="panel === 'threads'" v-model="filter" :options="filters" :label="titles.threads"/>
      <Notice v-if="panel === 'mentions' && room.encrypted">{{ t('rooms.mentionPrivacy') }}</Notice>
      <Notice v-if="!ws.online && panel !== 'members'">{{ panel === 'discussions' || panel === 'teamRooms' ? t('rooms.localRooms') : t('rooms.localMessages') }}</Notice>
      <template v-if="panel === 'teamRooms' || panel === 'discussions'">
        <ActionButton variant="plain" v-if="panel === 'teamRooms' && team && team.id !== current" class="back-to-team" @click="ws.run(() => ws.navigate(team!.id))">
          <ArrowLeft class="sm"/> <span class="clip">{{ t('rooms.goToTeam', { team: team.title }) }}</span>
        </ActionButton>
        <ActionButton v-if="canCreate" small class="new-room"
          :disabled="!ws.online" @click="app.dialog(panel === 'teamRooms' ? 'teamChannel' : 'discussion')">
          <Plus class="sm"/> {{ panel === 'teamRooms' ? t('rooms.createTeamChannel') : t('rooms.createDiscussion') }}
        </ActionButton>
        <TeamChannels v-if="panel === 'teamRooms' && team" :ws="ws" :team="team" :items="shownRooms" @changed="load(true)"/>
        <template v-else>
          <RoomEntry v-for="target in shownRooms" :key="target.id" class="person" :room="target"
            :joined="!!ws.findRoom(target.id)" @click="ws.run(() => ws.openRelated(target.id))"/>
        </template>
      </template>
      <Notice v-if="error" tone="error">{{ error }} <ActionButton variant="link" @click="load(true)">{{ t('common.retry') }}</ActionButton></Notice>
      <p v-else-if="panel === 'search' && !query" class="prompt">{{ t('rooms.scope', { room: room.title }) }}</p>
      <p v-else-if="!items.length && !shownFiles.length && !shownMembers.length && !shownRooms.length && !busy && !more" class="prompt">{{ query ? t('rooms.noMatches') : t('rooms.empty') }}</p>
      <div v-for="person in shownMembers" :key="person.id" class="member-row flex">
        <UserRow :ws="ws" :user="person" presence class="person grow" @click="app.showPerson(person, group === 'banned')">
          <span v-if="group === 'roles'" class="help clip">{{ ws.management.rolesFor(current, person.id).map(roleLabel).join(' · ') }}</span>
        </UserRow>
        <IconButton v-if="group !== 'banned' && person.id !== ws.user.id && ws.management.allowed('create-d', undefined, true)"
          :label="t('rooms.writeTo', { name: person.name })" :disabled="!ws.online" @click="dm(person)"><MessageSquare class="sm"/></IconButton>
      </div>
      <RoomFile v-for="file in shownFiles" :key="file.url + app.ui.cacheVersion" :ws="ws" :rid="current" :file="file" :gallery="shownFiles" @removed="removed"/>
      <div v-for="message in items" :key="message.id" class="result-row">
        <ActionButton variant="plain" class="result grow" @click="panel === 'threads' ? ws.threads.openThread(message) : ws.jump(message)">
          <span class="flex">
            <Avatar :ws="ws" :name="message.author.name" :username="message.author.username" size="small"/>
            <b class="clip grow">{{ message.author.name }}</b>
            <time class="muted">{{ shortTime(message.time) }}</time>
          </span>
          <span class="excerpt"><HighlightText :text="excerpt(message)" :query="highlight"/></span>
          <span v-if="panel === 'threads'" class="thread-info">{{ replies(message.replies) }} <ThreadBadge :ws="ws" :root="message"/></span>
        </ActionButton>
        <ResultActions :ws="ws" :message="message"/>
      </div>
      <div v-if="busy" class="prompt"><Spinner :label="t('common.loadingLabel')"/></div>
      <ActionButton v-else-if="more" small class="next" @click="load()">{{ t('rooms.more') }}</ActionButton>
    </section>
  </aside>
</template>

<style scoped>
.panel { background: var(--canvas); border-left: var(--border-line); display: flex; flex-direction: column;
  width: clamp(350px,30vw,460px); min-width: 0; height: 100%; }
header { padding: 0 var(--space-16) 0 var(--space-20); }
section { padding: var(--space-16); }
.panel.expanded { position: absolute; inset: 0; width: 100%; z-index: 4; }
.filters { display: grid; gap: var(--space-8); margin-bottom: var(--space-12); }
.filters .applied { color: var(--accent-text); background: var(--accent-bg); }
.member-row { gap: var(--space-6); }
.result-row { display: flex; align-items: flex-start; gap: var(--space-4); }
.result-row :deep(.icon) { margin-top: var(--space-12); }
.back-to-team,.result { width: 100%; text-align: left; padding: var(--space-10) var(--space-8);
  justify-content: flex-start; }
.back-to-team:hover,.result:hover { background: var(--hover); }
.result { display: flex; flex-direction: column; gap: var(--space-8); align-items: stretch; margin: var(--space-8) 0;
  font-size: var(--text-small); }
.result time { font-size: var(--text-time); }
.thread-info { color: var(--accent-text); font-size: var(--text-caption); }
.excerpt { color: var(--text); overflow-wrap: anywhere; line-height: 1.5; }
.prompt { text-align: center; font-size: var(--text-small); color: var(--secondary);
  padding: var(--space-24) var(--space-4); overflow-wrap: anywhere; }
.note,.next { margin-top: var(--space-16); }
.new-room { width: 100%; margin-bottom: var(--space-12); }
@media (max-width: 1120px) {
  .panel { position: absolute; inset: 0 0 0 auto; z-index: 4; width: min(440px,100%); box-shadow: var(--shadow); }
}
@media (max-width: 760px) {
  .panel { width: 100%; border: 0; box-shadow: none; padding-top: var(--safe-top); }
  header { gap: var(--space-8); padding-left: var(--space-8); }
}
</style>
