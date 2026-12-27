<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { Hash, LoaderCircle, Plus, Search, Users, X } from '@lucide/vue'
import { app } from '../app/store'
import type { Workspace } from '../app/workspace'
import { problem } from '../rocket/errors'
import type { Directory, User } from '../domain/model'
import Avatar from './Avatar.vue'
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
    <div class="control"><Search/><input v-model="term" data-focus type="search" aria-label="Поиск людей и каналов" :placeholder="invite ? 'Имя или логин' : 'Имя, логин или название канала'"/>
      <button v-if="term" aria-label="Очистить" @click="term = ''"><X class="sm"/></button>
    </div>
    <p v-if="error" class="note error">{{ error }}</p>
    <p v-if="!term" class="help">{{ invite ? 'Найдите участника рабочего пространства.' : 'Здесь можно начать диалог или присоединиться к открытому каналу.' }}</p>
    <p v-else-if="loading" class="help"><LoaderCircle class="spinner sm"/></p>
    <p v-else-if="!error && !result.rooms.length && !result.users.length" class="help">Ничего не найдено</p>
    <button v-for="person in result.users" :key="person.id" class="entry" :disabled="opening" @click="open(person)">
      <Avatar :ws="ws" :name="person.name" :username="person.username"/>
      <span class="grow"><b class="clip">{{ person.name }}</b><span class="help clip">@{{ person.username }}</span></span>
      <Plus v-if="invite"/>
    </button>
    <button v-for="room of result.rooms" :key="room.id" class="entry" :disabled="opening" @click="open(undefined, room.id)">
      <Hash/><span class="grow clip">{{ room.title }}</span><span class="help">{{ ws.findRoom(room.id) ? 'Открыть' : 'Вступить' }}</span>
    </button>
    <div v-if="!invite" class="create">
      <button class="btn" @click="app.dialog('create')"><Plus/> Создать канал</button>
      <button class="btn" @click="app.dialog('team')"><Users/> Создать команду</button>
    </div>
  </div>
</template>

<style scoped>
.directory p { margin-top: 13px; }
.entry { margin-top: 8px; display: flex; text-align: left; width: 100%; padding: 9px; gap: 12px; justify-content: flex-start; }
.entry:hover { background: var(--hover); }
.create { margin-top: 19px; display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 8px; }
</style>
