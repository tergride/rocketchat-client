<script setup lang="ts">
import { computed, ref } from 'vue'
import { app } from '../app/store'
import type { Presence } from '../domain/model'
import { problem } from '../rocket/errors'
import { presenceLabel } from './format'
import DialogFrame from './DialogFrame.vue'
import LoginForm from './LoginForm.vue'
import Accounts from './Accounts.vue'
import Directory from './Directory.vue'
import Settings from './Settings.vue'
import EncryptionPanel from './EncryptionPanel.vue'

const ws = computed(() => app.active)
const kind = app.ui.dialog
const profile = app.target
const leaving = computed(() => profile && app.sessions.get(profile.identity.key))
const stored = ref<{ drafts: boolean; posts: boolean }>()
const checking = ref(false)
if (kind === 'logout' && profile && !leaving.value) {
  checking.value = true
  void app.db.pendingWork(profile.identity.key).then(value => { stored.value = value })
    .catch(() => undefined).finally(() => { checking.value = false })
}
const pending = computed(() => {
  const session = leaving.value
  if (!session) return stored.value
  if (session.demo) return { drafts: false, posts: false }
  return {
    drafts: [...session.state.drafts.values()].some(draft => !!draft.text.trim() || !!draft.replyTo),
    posts: !!session.state.queue.length,
  }
})
const titles = {
  '': '', login: app.target ? 'Войти снова' : 'Добавить аккаунт', settings: 'Настройки', accounts: 'Мои аккаунты',
  invite: 'Пригласить в комнату', directory: 'Новый чат', create: 'Создать канал',
  status: 'Мой статус', logout: 'Выйти из аккаунта?', shortcuts: 'Сочетания клавиш', encryption: 'Сквозное шифрование',
}
const remove = ref(true)
const reset = ref(false)
const value = ref(kind === 'status' ? ws.value?.user.statusText ?? '' : '')
const status = ref<Presence>(ws.value?.user.status ?? 'online')
const members = ref('')
const privateRoom = ref(false)
const policy = ws.value?.server.encryption
const encrypted = ref(policy?.forcePrivate || policy?.defaultPrivate || false)
const saving = ref(false)
const error = ref('')
async function submit() {
  const current = ws.value
  saving.value = true
  try {
    if (kind === 'logout' && profile) await app.logout(profile.identity.key, remove.value, reset.value)
    if (current && kind === 'create') {
      const usernames = members.value.split(/[,\s]+/).map(x => x.trim().replace(/^@/, '')).filter(Boolean)
      const id = await current.client.create(value.value.trim(), privateRoom.value, usernames, encrypted.value)
      await current.navigate(id)
      app.ui.mobileRoom = true
    }
    if (current && kind === 'status') {
      await current.client.setStatus(status.value, value.value.trim())
      Object.assign(current.user, { status: status.value, statusText: value.value.trim() })
      current.state.profiles.set(current.user.username, current.user)
    }
    app.dialog('')
  } catch (e) { error.value = problem(e).message }
  finally { saving.value = false }
}
</script>

<template>
  <DialogFrame :title="titles[kind]" :wide="kind === 'settings'" :sheet="kind === 'accounts'" @close="app.dialog('')">
    <LoginForm v-if="kind === 'login'" :initial="profile?.identity.server.url ?? ws?.server.url" :relogin="!!profile"/>
    <Accounts v-else-if="kind === 'accounts'"/>
    <Settings v-else-if="kind === 'settings'" :ws="ws"/>
    <EncryptionPanel v-else-if="kind === 'encryption' && ws?.client.encryption" :ws="ws" :keys="ws.client.encryption"/>
    <Directory v-else-if="ws && (kind === 'directory' || kind === 'invite')" :ws="ws" :invite="kind === 'invite'"/>
    <form v-else class="stack" @submit.prevent="submit">
      <template v-if="kind === 'logout' && profile">
        <p>{{ profile.identity.user.name }} · {{ profile.identity.server.name }}</p>
        <p v-if="leaving?.demo" class="help">Локальный пример будет закрыт. Изменения в демо не сохранятся.</p>
        <template v-else>
          <label class="check"><input v-model="remove" type="checkbox"/> Удалить данные этого аккаунта с устройства</label>
          <div v-if="checking" class="help" role="status">Проверяем черновики и очередь отправки…</div>
          <div v-else-if="!pending && remove" class="note warning" role="alert">Не удалось проверить хранилище. При выходе вы потеряете все черновики и неотправленные сообщения этого аккаунта.</div>
          <div v-else-if="pending?.drafts || pending?.posts" class="note" :class="{ warning: remove }" role="status">
            <div v-if="pending.drafts">{{ remove ? 'Черновики будут удалены без возможности восстановления.' : 'Черновики сохранятся до следующего входа.' }}</div>
            <div v-if="pending.posts">{{ remove ? 'Неотправленные сообщения и вложения будут удалены из очереди.' : 'Отправка продолжится после входа в этот аккаунт.' }}</div>
          </div>
          <label class="check"><input v-model="reset" type="checkbox"/> Сбросить настройки этого аккаунта</label>
          <p class="help">Настройки приложения и файлы, сохранённые вручную, останутся на устройстве.</p>
        </template>
      </template>
      <template v-if="kind === 'create'">
        <label class="field">Название канала<input v-model="value" class="input" required data-focus placeholder="проект" autocapitalize="off"/></label>
        <label class="field">Участники<input v-model="members" class="input" placeholder="Логины через запятую"/></label>
        <label class="check"><input v-model="privateRoom" type="checkbox"/> Закрытый канал</label>
        <label v-if="privateRoom && policy?.enabled" class="check">
          <input v-model="encrypted" type="checkbox" :disabled="policy.forcePrivate"/> Сквозное шифрование
          {{ policy.forcePrivate ? '(обязательно)' : '' }}
        </label>
      </template>
      <template v-if="kind === 'status'">
        <label class="field">Доступность
          <select v-model="status"><option v-for="(label, key) of presenceLabel" :key="key" :value="key">{{ label }}</option></select>
        </label>
        <label class="field">Текст статуса<input v-model="value" data-focus class="input" maxlength="120" placeholder="Например, на встрече"/></label>
      </template>
      <p v-if="error" class="note error" role="alert">{{ error }}</p>
      <div class="actions">
        <button class="btn" type="button" @click="app.dialog('')">Отмена</button>
        <button class="btn" :class="kind === 'logout' ? 'negative' : 'primary'" type="submit" :disabled="saving || checking || kind === 'create' && !value.trim()">
          {{ kind === 'logout' ? 'Выйти' : kind === 'create' ? 'Создать' : 'Сохранить' }}
        </button>
      </div>
    </form>
  </DialogFrame>
</template>
