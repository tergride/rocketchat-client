<script setup lang="ts">
import { t } from '@/i18n'
import { ActionButton, Notice, SearchField, Spinner } from '@/ui/components'
import { onBeforeUnmount, ref, watch } from 'vue'
import { Plus, Users } from '@lucide/vue'
import { useClient } from '@/ui/composables/useClient'
import type { Workspace } from '@/app/sessions/workspace'
import { problem } from '@/domain/errors'
import type { Directory, User } from '@/domain/model'
import RoomEntry from './RoomEntry.vue'
import UserRow from '@/ui/shared/UserRow.vue'

const app = useClient()

const props = defineProps<{ ws: Workspace; invite: boolean }>()
const { ws } = props
const term = ref('')
const error = ref('')
const loading = ref(false)
const opening = ref(false)
const result = ref<Directory>({ users: [], rooms: [] })
let timer: ReturnType<typeof setTimeout> | undefined
let generation = 0
let disposed = false

watch(term, query => {
  const epoch = ++generation
  error.value = ''
  result.value = { users: [], rooms: [] }
  clearTimeout(timer)
  loading.value = !!query.trim()
  if (!loading.value) return
  timer = setTimeout(async () => {
    try {
      const match = await ws.rooms.find(query.trim())
      if (epoch === generation) {
        result.value = { users: match.users.filter(user => user.id !== ws.user.id), rooms: props.invite ? [] : match.rooms }
      }
    } catch (e) { if (epoch === generation) error.value = t(problem(e).key) }
    finally { if (epoch === generation) loading.value = false }
  }, 300)
})

async function open(person?: User, roomId?: string) {
  opening.value = true
  const dialog = app.ui.dialog
  const active = () => !disposed && ws === app.active && dialog === app.ui.dialog
  try {
    if (props.invite && person && ws.room) {
      const room = ws.room
      await ws.rooms.invite(room, person.id)
      if (!active() || ws.room?.id !== room.id) return
      app.notice('rooms.invited')
      ws.threads.closePanel()
    } else {
      if (!person && !roomId) return
      if (!await ws.rooms.enter(person ? { username: person.username } : { rid: roomId! }, active)) return
      app.ui.mobileRoom = true
    }
    app.dialog('')
  } catch (e) {
    ws.error(e, true)
    error.value = t(problem(e).key)
  } finally { opening.value = false }
}
onBeforeUnmount(() => { disposed = true; generation++; clearTimeout(timer) })
</script>

<template>
  <div class="directory">
    <SearchField v-model="term" :label="t('rooms.directory')" :clear-label="t('common.clear')" autofocus
      :placeholder="invite ? t('rooms.nameOrLogin') : t('rooms.searchHint')"/>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <p v-if="!term" class="help">{{ invite ? t('rooms.findMember') : t('rooms.directoryHint') }}</p>
    <p v-else-if="loading" class="help"><Spinner class="sm" :label="t('common.search')"/></p>
    <p v-else-if="!error && !result.rooms.length && !result.users.length" class="help">{{ t('rooms.notFound') }}</p>
    <UserRow v-for="person in result.users" :key="person.id" :ws="ws" :user="person" class="entry"
      :disabled="opening" @click="open(person)">
      <Plus v-if="invite"/>
    </UserRow>
    <RoomEntry v-for="room of result.rooms" :key="room.id" :room="room" :joined="!!ws.findRoom(room.id)"
      class="entry" :disabled="opening" @click="open(undefined, room.id)"/>
    <div v-if="!invite" class="create">
      <ActionButton @click="app.dialog('create')"><Plus/> {{ t('rooms.createChannel') }}</ActionButton>
      <ActionButton @click="app.dialog('team')"><Users/> {{ t('rooms.createTeam') }}</ActionButton>
    </div>
  </div>
</template>

<style scoped>
.directory p,.directory .note { margin-top: var(--space-12); }
.entry { margin-top: var(--space-8); }
.create { margin-top: var(--space-20); display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: var(--space-8); }
</style>
