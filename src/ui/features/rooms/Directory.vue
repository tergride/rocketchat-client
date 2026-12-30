<script setup lang="ts">
import { concealSpoilers } from '@/domain/spoilers'
import { t } from '@/i18n'
import { ActionButton, FormActions, IconButton, Notice, SearchField, SelectField, Spinner, TextField } from '@/ui/components'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Check, Eye, Plus, Users, X } from '@lucide/vue'
import { useClient } from '@/ui/composables/useClient'
import type { Workspace } from '@/app/sessions/workspace'
import { problem } from '@/domain/errors'
import type { Directory, DirectoryScope, DirectorySort, RoomPreview, RoomResult, User } from '@/domain/model'
import ArchivedHistory from './ArchivedHistory.vue'
import JoinInvitation from '../accounts/JoinInvitation.vue'
import InviteLink from './InviteLink.vue'
import RoomEntry from './RoomEntry.vue'
import UserRow from '@/ui/shared/UserRow.vue'
import { fullTime, participants } from '@/ui/shared/format'

const app = useClient()
const props = defineProps<{ ws: Workspace; invite: boolean }>()
const { ws } = props
const source = ws.room?.id
const canAdd = computed(() => !!ws.room && ws.room.id === source && ws.management.canInvite(ws.room))
const canLink = computed(() => !!ws.room && ws.room.id === source && ws.management.canInviteLink(ws.room))
const link = ref(false)
const joining = ref(false)
const term = ref(props.invite ? '' : app.ui.directoryQuery)
const people = computed(() => ws.management.allowed('view-outside-room', undefined, true) && ws.management.allowed('view-d-room', undefined, true))
const channels = computed(() => ws.management.allowed('view-c-room', undefined, true))
const canPreview = computed(() => ws.management.allowed('preview-c-room', undefined, true))
const scope = ref<DirectoryScope>(term.value && channels.value ? 'channels' : 'all')
const archive = ref<RoomResult>()
const order = ref<DirectorySort['order']>(1)
const field = ref<DirectorySort['field']>('name')
const options = computed(() => [
  { value: 'all', label: t('rooms.quickSearch') },
  ...(people.value ? [{ value: 'users', label: t('rooms.people') }] : []),
  ...(channels.value ? [{ value: 'channels', label: t('rooms.channels') }] : []),
  { value: 'teams', label: t('rooms.teams') }, { value: 'hidden', label: t('rooms.hidden') },
  { value: 'archived', label: t('rooms.archiveList') },
  ...(people.value ? [{ value: 'external', label: t('rooms.external') }] : []),
])
const sortable = computed(() => ['users', 'external', 'teams', 'channels'].includes(scope.value))
const fields = computed(() => {
  const full = ws.management.allowed('view-full-other-user-info')
  return [{ value: 'name', label: t('rooms.sortName') }, ...(['users', 'external'].includes(scope.value) ? [
    { value: 'username', label: t('rooms.sortLogin') },
    ...(full ? [{ value: 'email', label: t('accounts.email') }, { value: 'createdAt', label: t('rooms.created') }] : []),
  ] : [
    { value: 'createdAt', label: t('rooms.created') }, { value: 'usersCount', label: t('rooms.sortMembers') },
    { value: 'lastMessage', label: t('rooms.sortActivity') },
  ])]
})
watch(options, rows => { if (!rows.some(row => row.value === scope.value)) scope.value = 'all' })
watch(scope, () => { field.value = 'name'; order.value = 1 })
const error = ref('')
const loading = ref(false)
const opening = ref(false)
const result = ref<Directory>({ users: [], rooms: [] })
const group = ref(false)
const recipients = ref<User[]>([])
const selected = ref<RoomResult>()
const restoring = ref<RoomResult>()
const canRestore = computed(() => ws.management.allowed('unarchive-room') && ws.online)
async function restore(entry: RoomResult) {
  if (!entry.archived || busy.value || !canRestore.value || !ws.client.roomTools) return
  opening.value = true
  error.value = ''
  try {
    await ws.client.roomTools.restore(entry.id)
    if (!disposed && !ws.closedSession) await ws.refreshRooms()
    if (!disposed && !ws.closedSession && app.active === ws) {
      app.dialog('')
      await ws.navigate(entry.id)
      app.ui.mobileRoom = true
    }
  } catch (e) { error.value = t(problem(e).key) }
  finally { opening.value = false; restoring.value = undefined }
}
const details = ref<RoomPreview>()
const code = ref('')
const needsCode = ref(false)
const busy = computed(() => opening.value || !ws.online)
const canCreateDM = computed(() => ws.management.allowed('create-d', undefined, true))
const browse = computed(() => !props.invite && !group.value)
const canCreate = computed(() => ws.management.allowed('create-c', undefined, true) || ws.management.allowed('create-p', undefined, true))
const limit = computed(() => props.invite ? 50 : Math.max(1, (ws.server.directLimit ?? 1) - 1))
let generation = 0
let disposed = false

function includes(user: User) { return recipients.value.some(item => item.id === user.id) }
function pick(user: User) {
  if (includes(user)) recipients.value = recipients.value.filter(item => item.id !== user.id)
  else if (recipients.value.length < limit.value) {
    recipients.value.push(user)
    term.value = ''
  }
}
function toggleGroup() {
  group.value = !group.value
  scope.value = 'all'
  term.value = ''
  recipients.value = []
}

watch([term, scope, group, field, order], ([query, type], _, cleanup) => {
  const epoch = ++generation
  error.value = ''
  result.value = { users: [], rooms: [] }
  loading.value = !!query.trim() || type !== 'all'
  if (!loading.value) return
  const timer = setTimeout(() => { void search(epoch) }, query.trim() ? 300 : 0)
  cleanup(() => clearTimeout(timer))
}, { immediate: true })
async function search(epoch: number, offset = 0) {
  loading.value = true
  error.value = ''
  try {
    const found = await ws.rooms.find(term.value, scope.value, offset, sortable.value ? { field: field.value, order: order.value } : undefined)
    if (epoch !== generation) return
    const hideSelf = !browse.value || ws.server.selfDM === false
    const users = found.users.filter(user => !(hideSelf && user.id === ws.user.id))
    const rooms = browse.value ? found.rooms : []
    const before = result.value
    result.value = {
      users: [...before.users, ...users.filter(user => !before.users.some(u => u.id === user.id))],
      rooms: [...before.rooms, ...rooms.filter(room => !before.rooms.some(r => r.id === room.id))],
      next: found.next,
    }
  } catch (e) { if (epoch === generation) error.value = t(problem(e).key) }
  finally { if (epoch === generation) loading.value = false }
}

async function preview(room?: RoomResult) {
  selected.value = room
  details.value = undefined
  error.value = code.value = ''
  needsCode.value = !!room?.locked
  if (!room || !ws.client.previewRoom || !canPreview.value) return
  const id = room.id
  loading.value = true
  try {
    const response = await ws.client.previewRoom(id)
    if (selected.value?.id !== id) return
    details.value = response
    needsCode.value = response.code && !ws.management.allowed('join-without-join-code')
  } catch (e) { if (selected.value?.id === id) error.value = t(problem(e).key) }
  finally { loading.value = false }
}

async function open(person?: User, entry?: RoomResult) {
  if (busy.value) return
  opening.value = true
  error.value = ''
  const dialog = app.ui.dialog
  const active = () => !disposed && ws === app.active && dialog === app.ui.dialog
  try {
    if (props.invite) {
      if (!canAdd.value || !ws.room) return
      const room = ws.room
      await ws.rooms.invite(room, person?.id ?? recipients.value.map(user => user.id))
      if (!active() || ws.room?.id !== room.id) return
      app.notice('rooms.invited')
      ws.threads.closePanel()
    } else {
      const target = entry ? { rid: entry.id, code: code.value || undefined, team: entry.team }
        : { username: person?.username ?? recipients.value.map(user => user.username) }
      if (!await ws.rooms.enter(target, active)) return
      app.ui.mobileRoom = true
    }
    app.dialog('')
  } catch (e) {
    if (!active()) return
    ws.error(e, true)
    if (entry && problem(e).key === 'rooms.joinCodeError') {
      selected.value = entry
      needsCode.value = true
    }
    error.value = t(problem(e).key)
  } finally { opening.value = false }
}
onBeforeUnmount(() => { disposed = true; generation++ })
</script>

<template>
  <JoinInvitation v-if="joining" :ws="ws" @cancel="joining = false"/>
  <div v-else-if="restoring" class="stack">
    <h3>{{ restoring.title }}</h3>
    <Notice>{{ t('rooms.unarchiveHint') }}</Notice>
    <FormActions :disabled="busy || !canRestore" @cancel="restoring = undefined" @confirm="restore(restoring!)">{{ t('rooms.unarchive') }}</FormActions>
  </div>
  <ArchivedHistory v-else-if="archive" :ws="ws" :room="archive" @back="archive = undefined"/>
  <form v-else-if="selected" class="stack" @submit.prevent="open(undefined, selected)">
    <ActionButton variant="link" :disabled="opening" @click="preview()">{{ t('rooms.backToList') }}</ActionButton>
    <h3>{{ selected.title }}</h3>
    <Spinner v-if="loading" :label="t('common.loading')"/>
    <p v-if="details?.topic || selected.topic">{{ details?.topic || selected.topic }}</p>
    <p v-if="details?.description" class="help">{{ details.description }}</p>
    <Notice v-if="details?.announcement">{{ details.announcement }}</Notice>
    <p v-if="selected.members" class="help">{{ participants(selected.members) }}</p>
    <div v-for="msg in details?.messages" :key="msg.id">
      <b>{{ msg.author.name }}</b> <time class="help">{{ fullTime(msg.time) }}</time>
      <p class="excerpt">{{ concealSpoilers(msg.text) }}</p>
    </div>
    <TextField v-if="needsCode" v-model="code" type="password" :label="t('rooms.joinCode')" required autocomplete="off"/>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <ActionButton variant="primary" type="submit" :disabled="busy || loading || (needsCode && !code)">{{ t('common.join') }}</ActionButton>
  </form>
  <InviteLink v-else-if="invite && canLink && (link || !canAdd) && ws.room" :ws="ws" :room="ws.room" :back="canAdd" @back="link = false"/>
  <Notice v-else-if="invite && !canAdd">{{ t('errors.denied') }}</Notice>
  <div v-else class="directory">
    <div v-if="invite && !group" class="filters">
      <ActionButton small @click="toggleGroup"><Users/>{{ t('rooms.batchInvite') }}</ActionButton>
      <ActionButton v-if="canLink" small @click="link = true">{{ t('rooms.inviteLink') }}</ActionButton>
    </div>
    <div v-if="browse" class="filters">
      <SelectField v-model="scope" :label="t('rooms.browse')" :options="options"/>
      <template v-if="sortable">
        <SelectField v-model="field" :label="t('rooms.sortBy')" :options="fields"/>
        <ActionButton small @click="order = order === 1 ? -1 : 1">{{ t(order === 1 ? 'rooms.asc' : 'rooms.desc') }}</ActionButton>
      </template>
      <ActionButton small @click="joining = true">{{ t('accounts.joinByInvite') }}</ActionButton>
      <ActionButton v-if="canCreateDM && limit > 1" small @click="toggleGroup"><Users/>{{ t('rooms.groupDM') }}</ActionButton>
    </div>
    <div v-if="group" class="stack selection">
      <ActionButton variant="link" @click="toggleGroup">{{ t('common.back') }}</ActionButton>
      <p>{{ t(invite ? 'rooms.batchLimit' : 'rooms.groupLimit', { count: limit }) }}</p>
      <div class="chips">
        <ActionButton v-for="user in recipients" :key="user.id" small @click="pick(user)">{{ user.name }}<X class="sm"/></ActionButton>
      </div>
      <ActionButton variant="primary" :disabled="!recipients.length || busy" @click="open()">{{ t(invite ? 'rooms.invite' : 'rooms.startChat') }}</ActionButton>
    </div>
    <SearchField v-model="term" :label="t('rooms.directory')" :clear-label="t('common.clear')" autofocus
      :placeholder="!browse ? t('rooms.nameOrLogin') : t('rooms.searchHint')"/>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <p v-if="!term && scope === 'all'" class="help">{{ browse ? t('rooms.directoryHint') : t('rooms.findMember') }}</p>
    <p v-else-if="!loading && !error && !result.rooms.length && !result.users.length" class="help">{{ t('rooms.notFound') }}</p>
    <UserRow v-if="browse && !term && scope === 'all' && canCreateDM && ws.server.selfDM !== false" :ws="ws" :user="ws.user" :detail="t('rooms.selfDM')" class="entry"
      :disabled="busy" @click="open(ws.user)"/>
    <UserRow v-for="person in result.users" :key="person.id" :ws="ws" :user="person" class="entry"
      :aria-pressed="group ? includes(person) : undefined"
      :disabled="busy || (group && recipients.length >= limit && !includes(person)) ||
        (!invite && !canCreateDM && !ws.state.rooms.some(room => room.peerId === person.id))"
      @click="group ? pick(person) : open(person)">
      <Check v-if="group && includes(person)"/><Plus v-else-if="invite || group"/>
    </UserRow>
    <div v-for="room of result.rooms" :key="room.id" class="entry flex">
      <template v-if="room.archived">
        <RoomEntry :room="room" joined class="grow" :disabled="busy || !room.type" @click="archive = room"/>
        <ActionButton v-if="canRestore" small :disabled="busy" @click="restoring = room">{{ t('rooms.unarchive') }}</ActionButton>
        <span v-else class="help">{{ t('rooms.archived') }}</span>
      </template>
      <RoomEntry v-else :room="room" :joined="room.hidden || !!ws.findRoom(room.id)" class="grow"
        :disabled="busy" @click="room.locked && !ws.findRoom(room.id) && !room.hidden ? preview(room) : open(undefined, room)"/>
      <IconButton v-if="canPreview && !room.hidden && !ws.findRoom(room.id)" :disabled="busy" :label="t('rooms.previewRoom', { name: room.title })"
        @click="preview(room)"><Eye/></IconButton>
    </div>
    <p v-if="loading"><Spinner class="sm" :label="t('common.search')"/></p>
    <ActionButton v-else-if="result.next" variant="link" @click="search(generation, result.next)">{{ t('rooms.more') }}</ActionButton>
    <div v-if="browse && canCreate" class="create">
      <ActionButton @click="app.dialog('create')"><Plus/> {{ t('rooms.createChannel') }}</ActionButton>
      <ActionButton v-if="ws.management.allowed('create-team', undefined, true)" @click="app.dialog('team')"><Users/> {{ t('rooms.createTeam') }}</ActionButton>
    </div>
  </div>
</template>

<style scoped>
.filters,.chips { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-8); }
.filters,.selection { margin-bottom: var(--space-12); }
.excerpt { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 7em; overflow: auto; }
.directory p,.directory .note { margin-top: var(--space-12); }
.entry { margin-top: var(--space-8); }
.create { margin-top: var(--space-20); display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: var(--space-8); }
</style>
