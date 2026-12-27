<script setup lang="ts">
import { computed, ref } from 'vue'
import { app, type CreationDialog } from '../app/store'
import type { Workspace } from '../app/workspace'
import type { RoomCreation } from '../domain/model'
import { ClientError, problem } from '../rocket/errors'

const { ws, kind } = defineProps<{ ws: Workspace; kind: CreationDialog }>()
const source = ws.room?.id
const parent = computed(() => source ? ws.findRoom(source) : undefined)
const messageId = app.ui.parentMessage || undefined
const policy = ws.server.encryption
const name = ref('')
const members = ref('')
const discussion = kind === 'discussion'
const team = kind === 'team'
const child = kind === 'teamChannel'
const privateRoom = ref(discussion ? parent.value?.type !== 'c' : child && parent.value?.type === 'p')
const mandatory = computed(() => !!policy?.enabled && !!policy.forcePrivate || discussion && !!parent.value?.encrypted)
const encrypted = ref(mandatory.value || !!policy?.defaultPrivate)
const saving = ref(false)
const created = ref<{ id: string; skipped: number; encrypted: boolean }>()
const error = ref('')

function options(): RoomCreation {
  const usernames = [...new Set(members.value.split(/[,\s]+/).map(x => x.trim().replace(/^@/, '')).filter(Boolean))]
  const common = { name: name.value.trim(), usernames, encrypted: privateRoom.value && (mandatory.value || encrypted.value) }
  const room = parent.value
  if (discussion) {
    if (!room || room.parentId || room.archived || messageId && !ws.messages.some(m => m.id === messageId && m.rid === source)) {
      throw new ClientError('missing', 'Исходная комната или сообщение больше недоступны.')
    }
    return { ...common, kind: 'discussion', parent: room, messageId }
  }
  if (team) return { ...common, kind: 'team', privateRoom: privateRoom.value }
  if (child && !room?.teamId) throw new ClientError('missing', 'Команда больше недоступна.')
  return { ...common, kind: 'channel', teamId: child ? room?.teamId : undefined, privateRoom: privateRoom.value }
}

async function submit() {
  if (!ws.online || saving.value || !name.value.trim()) return
  saving.value = true
  error.value = ''
  try {
    if (!created.value) {
      const request = options()
      created.value = { ...await ws.client.create(request), encrypted: request.encrypted }
    }
    if (app.active !== ws || app.ui.dialog !== kind) return
    const result = created.value
    await ws.navigate(result.id)
    if (app.active !== ws || app.ui.dialog !== kind) return
    app.ui.mobileRoom = true
    app.dialog('')
    if (result.encrypted && !ws.room?.encrypted) {
      app.notice('Сервер создал комнату без шифрования. Проверьте настройки перед отправкой.')
    } else if (result.skipped) app.notice('Не все участники добавлены. Проверьте состав комнаты.')
  } catch (e) {
    error.value = created.value ? 'Комната уже создана. Не удалось её открыть.' : problem(e).message
  } finally { saving.value = false }
}
</script>

<template>
  <form class="stack" @submit.prevent="submit">
    <p v-if="discussion || child" class="help">{{ child ? 'Команда' : 'Исходная комната' }} «{{ parent?.title }}»</p>
    <label class="field">{{ team ? 'Название команды' : discussion ? 'Название обсуждения' : 'Название канала' }}
      <input v-model="name" class="input" required data-focus :disabled="saving || !!created" :placeholder="discussion ? 'Тема обсуждения' : 'проект'" autocapitalize="off"/>
    </label>
    <label class="field">Участники<input v-model="members" class="input" :disabled="saving || !!created" placeholder="Логины через запятую" autocapitalize="off"/></label>
    <label v-if="!discussion" class="check">
      <input v-model="privateRoom" type="checkbox" :disabled="saving || !!created"/> {{ team ? 'Закрытая команда' : 'Закрытый канал' }}
    </label>
    <label v-if="privateRoom && policy?.enabled" class="check">
      <input v-model="encrypted" type="checkbox" :disabled="mandatory || saving || !!created"/> Сквозное шифрование
      {{ mandatory ? '(обязательно)' : '' }}
    </label>
    <p v-if="discussion" class="help">Название обсуждения увидят участники исходной комнаты. {{ messageId ? 'Автор сообщения получит приглашение.' : '' }}</p>
    <p v-if="error" class="note error" role="alert">{{ error }}</p>
    <div class="actions">
      <button class="btn" type="button" @click="app.dialog('')">Отмена</button>
      <button class="btn primary" type="submit" :disabled="saving || !name.trim() || !ws.online">{{ created ? 'Открыть' : 'Создать' }}</button>
    </div>
  </form>
</template>
