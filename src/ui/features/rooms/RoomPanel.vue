<script setup lang="ts">
import { t } from '@/i18n'
import { ActionButton, IconButton, Notice, SearchField, Spinner } from '@/ui/components'
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { ArrowLeft, Hash, Plus, UserPlus, X } from '@lucide/vue'
import { useClient } from '@/ui/composables/useClient'
import type { Panel, Workspace } from '@/app/sessions/workspace'
import { preview } from '@/domain/history'
import type { Attachment, RelatedRoom, ThreadFilter, User } from '@/domain/model'
import { problem } from '@/domain/errors'
import { previewLabel, replies, shortTime } from '@/ui/shared/format'
import AttachmentView from '@/ui/shared/AttachmentView.vue'
import Avatar from '@/ui/shared/Avatar.vue'
import RoomEntry from './RoomEntry.vue'
import ThreadBadge from '../messages/ThreadBadge.vue'
import ThreadFollowButton from '../messages/ThreadFollowButton.vue'
import Timeline from '../messages/Timeline.vue'
import UserRow from '@/ui/shared/UserRow.vue'

const app = useClient()

const props = defineProps<{ ws: Workspace; panel: Panel }>()
const { ws, panel } = props
const titles = computed(() => ({ search: t('rooms.search'), pinned: t('rooms.pinned'), starred: t('rooms.starred'), threads: t('rooms.threads'), files: t('rooms.files'), members: t('rooms.members'), thread: t('rooms.thread'), teamRooms: t('rooms.teamChannels'), discussions: t('rooms.discussions') }))
const filters = computed<Record<ThreadFilter, string>>(() => ({ all: t('rooms.all'), following: t('rooms.following'), unread: t('rooms.unread') }))
const current = ws.state.current
const room = computed(() => ws.findRoom(current)!)
const query = ref('')
const filter = ref<ThreadFilter>('all')
const ids = ref<string[]>([])
const members = ref<User[]>([])
const files = ref<Attachment[]>([])
const related = ref<RelatedRoom[]>([])
const team = computed(() => ws.state.rooms.find(r => r.teamMain && r.teamId === room.value?.teamId))
const busy = ref(false)
const more = ref(false)
const error = ref('')
const items = computed(() => {
  const values = new Map(ws.messages.map(m => [m.id, m]))
  return ids.value.flatMap(id => values.get(id) ?? []).filter(m =>
    panel === 'pinned' ? m.pinned : panel === 'starred' ? m.starred : true)
})
let generation = 0
let offset = 0
let timer: ReturnType<typeof setTimeout> | undefined

// A file list requested before the DDP removal can arrive afterwards.
const removedFiles = new Set<string>()
const available = (file: Attachment) => !file.id || !removedFiles.has(file.id)
if (panel === 'files') watch(() => ws.feeds.get(current), (messages, previous) => {
  const before = removedFiles.size
  const remaining = new Set<string>()
  for (const message of messages) {
    if (message.removedFiles === 'all') continue
    remaining.add(message.id)
    for (const id of message.removedFiles ?? []) removedFiles.add(id)
  }
  for (const message of previous ?? []) {
    if (!message.attachments.length || remaining.has(message.id)) continue
    for (const file of message.attachments) if (file.id) removedFiles.add(file.id)
  }
  if (before === removedFiles.size) return
  const kept = files.value.filter(available)
  offset = Math.max(0, offset - (files.value.length - kept.length))
  files.value = kept
}, { immediate: true })

async function load(reset = false) {
  if (panel === 'thread') return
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
      const result = await ws.rooms.related(room.value, panel, offset)
      if (stamp !== generation) return
      related.value.push(...result.rooms)
      offset += result.count
      more.value = result.more
    } else if (panel === 'members') {
      const result = await ws.rooms.members(room.value, offset)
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
      const result = ws.online ? await ws.rooms.files(room.value, offset) :
        { files: ws.messages.flatMap(m => m.attachments), count: 0, more: false }
      if (stamp !== generation) return
      const kept = result.files.filter(available)
      files.value.push(...kept)
      offset += Math.max(0, result.count - (result.files.length - kept.length))
      more.value = result.more
    } else {
      const result = await ws.actions.list(panel, filter.value, query.value.trim(), offset)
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
watch(query, () => {
  generation++
  clearTimeout(timer)
  ids.value = []
  error.value = ''
  more.value = false
  busy.value = !!query.value.trim()
  timer = setTimeout(() => { void load(true) }, 330)
})
watch(filter, () => { void load(true) })
watch(() => room.value?.threadUnread.join(','), () => {
  if (panel === 'threads' && filter.value === 'unread') void load(true)
})
onMounted(() => { void load(true) })
onBeforeUnmount(() => { generation++; clearTimeout(timer) })
</script>

<template>
  <aside class="panel" :aria-label="titles[panel]">
    <header class="section-header">
      <IconButton v-if="app.ui.compact" :label="ws.state.previousPanel ? t('rooms.backToList') : t('rooms.backToRoom')" @click="ws.threads.backPanel()"><ArrowLeft class="lg"/></IconButton>
      <h3 class="grow">{{ titles[panel] }}</h3>
      <IconButton v-if="panel === 'thread' && ws.root" :label="t('rooms.toParent')" @click="ws.jump(ws.root!)"><Hash/></IconButton>
      <ThreadFollowButton v-if="panel === 'thread' && ws.root" :ws="ws" :root="ws.root" icon-only/>
      <IconButton v-if="panel === 'members' && room.type !== 'd'" :label="t('rooms.invite')" @click="app.dialog('invite')"><UserPlus/></IconButton>
      <IconButton v-if="!app.ui.compact" :label="t('common.closePanel')" @click="ws.threads.closePanel()"><X/></IconButton>
    </header>
    <Timeline v-if="panel === 'thread'" :key="ws.state.thread" :ws="ws" :thread="ws.state.thread"/>
    <section v-else class="scroll">
      <SearchField v-if="panel === 'search'" v-model="query" :label="t('rooms.searchMessages')" :clear-label="t('rooms.clearSearch')" autofocus/>
      <div v-if="panel === 'threads'" class="switches">
        <button v-for="(label, key) of filters" :key="key" :aria-pressed="filter === key" @click="filter = key">{{ label }}</button>
      </div>
      <Notice v-if="!ws.online && panel !== 'members'">{{ panel === 'discussions' || panel === 'teamRooms' ? t('rooms.localRooms') : t('rooms.localMessages') }}</Notice>
      <template v-if="panel === 'teamRooms' || panel === 'discussions'">
        <button v-if="panel === 'teamRooms' && team && team.id !== current" class="back-to-team" @click="ws.run(() => ws.navigate(team!.id))">
          <ArrowLeft class="sm"/> <span class="clip">{{ t('rooms.goToTeam', { team: team.title }) }}</span>
        </button>
        <ActionButton v-if="!room.archived && (panel === 'teamRooms' || !room.readOnly)" small class="new-room"
          :disabled="!ws.online" @click="app.dialog(panel === 'teamRooms' ? 'teamChannel' : 'discussion')">
          <Plus class="sm"/> {{ panel === 'teamRooms' ? t('rooms.createTeamChannel') : t('rooms.createDiscussion') }}
        </ActionButton>
        <RoomEntry v-for="target in related" :key="target.id" class="person" :room="target"
          :joined="!!ws.findRoom(target.id)" @click="ws.run(() => ws.openRelated(target.id))"/>
      </template>
      <Notice v-if="error" tone="error">{{ error }} <button class="link" @click="load(true)">{{ t('common.retry') }}</button></Notice>
      <p v-else-if="panel === 'search' && !query" class="prompt">{{ t('rooms.scope', { room: room.title }) }}</p>
      <p v-else-if="!items.length && !files.length && !members.length && !related.length && !busy && !more" class="prompt">{{ query ? t('rooms.noMatches') : t('rooms.empty') }}</p>
      <UserRow v-for="person in members" :key="person.id" :ws="ws" :user="person" presence class="person"
        :disabled="person.id === ws.user.id" @click="dm(person)"/>
      <AttachmentView v-for="file in files" :key="file.url + app.ui.cacheVersion" :ws="ws" :rid="current" :file="file" compact/>
      <button v-for="message in items" :key="message.id" class="result" @click="panel === 'threads' ? ws.threads.openThread(message) : ws.jump(message)">
        <span class="flex">
          <Avatar :ws="ws" :name="message.author.name" :username="message.author.username" size="small"/>
          <b class="clip grow">{{ message.author.name }}</b>
          <time class="muted">{{ shortTime(message.time) }}</time>
        </span>
        <span class="excerpt">{{ previewLabel(preview(message)) }}</span>
        <span v-if="panel === 'threads'" class="thread-info">{{ replies(message.replies) }} <ThreadBadge :ws="ws" :root="message"/></span>
      </button>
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
.switches { display: flex; gap: var(--space-2); padding: var(--space-4); border-radius: var(--radius-control);
  background: var(--fill); }
.switches button { flex: 1; padding: var(--space-8) var(--space-6); color: var(--secondary);
  font-size: var(--text-caption); }
.switches button[aria-pressed=true] { background: var(--canvas); color: var(--accent-text);
  font-weight: var(--weight-medium); box-shadow: var(--shadow-selected); }
@media (max-width: 1120px) {
  .panel { position: absolute; inset: 0 0 0 auto; z-index: 4; width: min(440px,100%); box-shadow: var(--shadow); }
}
@media (max-width: 760px) {
  .panel { width: 100%; border: 0; box-shadow: none; padding-top: var(--safe-top); }
  header { gap: var(--space-8); padding-left: var(--space-8); }
}
</style>
