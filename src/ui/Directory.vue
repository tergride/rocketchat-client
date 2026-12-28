<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { Plus, Users } from '@lucide/vue'
import { app } from '../app/store'
import type { Workspace } from '../app/workspace'
import { problem } from '../rocket/errors'
import type { Directory, User } from '../domain/model'
import ActionButton from './ActionButton.vue'
import Notice from './Notice.vue'
import RoomEntry from './RoomEntry.vue'
import SearchField from './SearchField.vue'
import Spinner from './Spinner.vue'
import UserRow from './UserRow.vue'

const props = defineProps<{ ws: Workspace; invite: boolean }>()
const { ws } = props
const term = ref('')
const error = ref('')
const loading = ref(false)
const opening = ref(false)
const result = ref<Directory>({ users: [], rooms: [] })
let timer: ReturnType<typeof setTimeout> | undefined
let generation = 0

watch(term, query => {
  const epoch = ++generation
  error.value = ''
  result.value = { users: [], rooms: [] }
  clearTimeout(timer)
  loading.value = !!query.trim()
  if (!loading.value) return
  timer = setTimeout(async () => {
    try {
      const match = await ws.client.find(query.trim())
      if (epoch === generation) {
        result.value = { users: match.users.filter(user => user.id !== ws.user.id), rooms: props.invite ? [] : match.rooms }
      }
    } catch (e) { if (epoch === generation) error.value = problem(e).message }
    finally { if (epoch === generation) loading.value = false }
  }, 300)
})

async function open(person?: User, roomId?: string) {
  opening.value = true
  const dialog = app.ui.dialog
  try {
    if (props.invite && person && ws.room) {
      await ws.client.invite(ws.room, person.id)
      await ws.refreshRooms()
      app.notice('Приглашение отправлено')
      ws.closePanel()
    } else {
      const rid = person ? await ws.client.direct(person.username) : roomId
      if (!rid) return
      if (!person && !ws.findRoom(rid)) await ws.client.join(rid)
      if (ws !== app.active || dialog !== app.ui.dialog) return
      await ws.navigate(rid)
      app.ui.mobileRoom = true
    }
    app.dialog('')
  } catch (e) {
    ws.error(e, true)
    error.value = problem(e).message
  } finally { opening.value = false }
}
onBeforeUnmount(() => { generation++; clearTimeout(timer) })
</script>

<template>
  <div class="directory">
    <SearchField v-model="term" label="Поиск людей и каналов" clear-label="Очистить" autofocus
      :placeholder="invite ? 'Имя или логин' : 'Имя, логин или название канала'"/>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <p v-if="!term" class="help">{{ invite ? 'Найдите участника рабочего пространства.' : 'Здесь можно начать диалог или присоединиться к открытому каналу.' }}</p>
    <p v-else-if="loading" class="help"><Spinner class="sm" label="Поиск"/></p>
    <p v-else-if="!error && !result.rooms.length && !result.users.length" class="help">Ничего не найдено</p>
    <UserRow v-for="person in result.users" :key="person.id" :ws="ws" :user="person" class="entry"
      :disabled="opening" @click="open(person)">
      <Plus v-if="invite"/>
    </UserRow>
    <RoomEntry v-for="room of result.rooms" :key="room.id" :room="room" :joined="!!ws.findRoom(room.id)"
      class="entry" :disabled="opening" @click="open(undefined, room.id)"/>
    <div v-if="!invite" class="create">
      <ActionButton @click="app.dialog('create')"><Plus/> Создать канал</ActionButton>
      <ActionButton @click="app.dialog('team')"><Users/> Создать команду</ActionButton>
    </div>
  </div>
</template>

<style scoped>
.directory p,.directory .note { margin-top: var(--space-12); }
.entry { margin-top: var(--space-8); }
.create { margin-top: var(--space-20); display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: var(--space-8); }
</style>
