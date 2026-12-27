<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { KeyRound, LoaderCircle, LockKeyhole, ShieldCheck } from '@lucide/vue'
import { app } from '../app/store'
import type { Workspace } from '../app/workspace'
import type { Encryption } from '../domain/model'
import { ClientError, problem } from '../rocket/errors'
import { requestEmailCode } from '../rocket/client'

const { ws, keys } = defineProps<{ ws: Workspace; keys: Encryption }>()
type Mode = 'loading' | 'locked' | 'ready' | 'setup' | 'change' | 'reset'
const mode = ref<Mode>('loading')
const current = ref('')
const passphrase = ref('')
const confirm = ref('')
const method = ref('totp')
const code = ref('')
const agreed = ref(false)
const busy = ref(false)
const error = ref('')
const result = ref('')
const changeRoom = ref<{ id: string; enabled: boolean }>()

function page(value: Mode) {
  mode.value = value
  changeRoom.value = undefined
  error.value = result.value = current.value = passphrase.value = confirm.value = code.value = ''
  agreed.value = false
}

async function act(job: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  error.value = result.value = ''
  try { await job() }
  catch (e) {
    if (problem(e).reason === 'expired') ws.error(e)
    else error.value = e instanceof DOMException ? 'Не удалось обработать ключи этой комнаты.' : problem(e).message
  }
  finally { busy.value = false }
}

function lookup() {
  return act(async () => page(await keys.state()))
}

function emailCode() {
  return act(async () => {
    await requestEmailCode(ws.server, ws.user.username)
    result.value = 'Код запрошен. Проверьте почту.'
  })
}

async function submit() {
  if (mode.value === 'reset') {
    if (!agreed.value) return
    await ws.resetKeys(method.value, code.value)
    return
  }
  if (mode.value === 'locked') await keys.unlock(current.value)
  else {
    if (passphrase.value !== confirm.value) throw new ClientError('invalid', 'Введённые пароли не совпадают.')
    if (mode.value === 'change') await keys.change(current.value, passphrase.value)
    else await keys.create(passphrase.value)
  }
  const changed = mode.value === 'change'
  page('ready')
  await ws.refreshKeys()
  if (changed) result.value = 'Пароль шифрования изменён. Введите его на других устройствах.'
  else if (ws.room?.keyState === 'ready') app.dialog('')
}

function prepare() {
  return act(async () => {
    const room = ws.room
    if (!room?.encrypted) return
    await ws.refreshKeys()
    if (ws.findRoom(room.id)?.keyState !== 'ready') await keys.prepare(room.id, true)
    await ws.refreshKeys()
    if (ws.findRoom(room.id)?.keyState !== 'ready') {
      result.value = 'Запрос отправлен. Подождите, пока участник с доступом к ключу откроет клиент.'
      return
    }
    const count = await keys.share(room.id)
    result.value = count ? `Ключ передан участникам · ${count}` : 'Ключ комнаты готов.'
  })
}

function share() {
  return act(async () => {
    if (!ws.room?.encrypted) return
    const count = await keys.share(ws.room.id)
    result.value = count ? `Ключ передан участникам · ${count}` : 'Нет участников, ожидающих ключ.'
  })
}
function confirmChange() {
  const action = changeRoom.value
  if (!action || action.id !== ws.room?.id) return
  return act(async () => {
    changeRoom.value = undefined
    await ws.setEncryption(action.id, action.enabled)
    result.value = action.enabled ? 'Шифрование включено.' : 'Шифрование выключено.'
  })
}
onMounted(lookup)
</script>

<template>
  <div class="stack">
    <p class="flex muted clip"><KeyRound class="sm"/> @{{ ws.user.username }} · {{ ws.server.name }}</p>
    <div v-if="mode === 'loading'" class="flex">
      <LoaderCircle v-if="busy" class="spinner"/> <button v-else class="btn" @click="lookup">Проверить ещё раз</button>
    </div>
    <section v-else-if="mode === 'ready'" class="stack">
      <div class="flex"><ShieldCheck/> <strong>Ключи аккаунта открыты</strong></div>
      <p class="help">После перезапуска приложения для чтения защищённых комнат понадобится пароль шифрования.</p>
      <div v-if="ws.room?.encrypted" class="note stack">
        <h3 class="clip">{{ ws.room.title }}</h3>
        <template v-if="ws.room.keyState === 'ready'">
          <p>Участники без ключа смогут прочитать переписку, включая доступную историю.</p>
          <button class="btn" :disabled="busy || !ws.online" @click="share">Передать ключ участникам</button>
        </template>
        <template v-else>
          <p>Запросите ключ у участников. Если ключа у комнаты ещё нет, он будет создан и передан участникам.</p>
          <button class="btn primary" :disabled="busy || !ws.online" @click="prepare">Получить ключ комнаты</button>
        </template>
      </div>
      <div v-if="ws.room && ws.room.type !== 'c' && !ws.room.federated && !ws.room.archived && ws.server.encryption?.enabled" class="stack">
        <p v-if="ws.room.type === 'p' && ws.room.encrypted && ws.server.encryption.forcePrivate" class="help">Сервер требует шифрования закрытых комнат.</p>
        <template v-else-if="changeRoom && changeRoom.id === ws.room.id && changeRoom.enabled !== ws.room.encrypted">
          <p class="note warning">{{ changeRoom.enabled
            ? 'Новые сообщения будут зашифрованы. Старая переписка останется без изменений. Участникам потребуются ключи.'
            : 'Новые сообщения будут доступны серверу в открытом виде. Для чтения зашифрованной истории по-прежнему потребуются ключи.' }}</p>
          <div class="flex wrap">
            <button class="btn" :disabled="busy" @click="changeRoom = undefined">Отмена</button>
            <button class="btn primary" :disabled="busy || !ws.online" @click="confirmChange">Подтвердить изменение</button>
          </div>
        </template>
        <button v-else class="btn" :disabled="busy || !ws.online" @click="changeRoom = { id: ws.room.id, enabled: !ws.room.encrypted }">
          {{ ws.room.encrypted ? 'Выключить' : 'Включить' }} шифрование в «{{ ws.room.title }}»
        </button>
      </div>
      <div class="flex wrap">
        <button class="btn" :disabled="busy || !ws.online" @click="page('change')">Изменить пароль</button>
        <button class="btn" :disabled="busy" @click="ws.lockKeys(); page('locked')"><LockKeyhole/> Закрыть ключи</button>
      </div>
    </section>
    <form v-else class="stack" @submit.prevent="act(submit)">
      <template v-if="mode === 'reset'">
        <p class="note warning">Сервер завершит сеансы на всех устройствах. Старые сообщения и файлы могут стать недоступны. Сначала попробуйте сменить пароль шифрования на устройстве с открытыми ключами.</p>
        <label class="field">Подтвердите действие
          <select v-model="method" :disabled="busy" @change="code = result = error = ''">
            <option value="totp">Код из приложения</option>
            <option value="email">Код из письма</option>
            <option value="password">Пароль аккаунта</option>
          </select>
        </label>
        <label class="field">{{ method === 'password' ? 'Пароль аккаунта' : 'Код подтверждения' }}
          <input v-model="code" required type="password" class="input" :autocomplete="method === 'password' ? 'current-password' : 'one-time-code'"/>
        </label>
        <button v-if="method === 'email'" class="link" type="button" :disabled="busy || !ws.online" @click="emailCode">Запросить код по почте</button>
        <label class="check"><input v-model="agreed" required type="checkbox"/> Я понимаю, что доступ к переписке может быть потерян</label>
      </template>
      <template v-else>
        <p v-if="mode === 'locked'" class="help">Используйте пароль сквозного шифрования из Rocket.Chat. Пароль для входа в аккаунт здесь не подойдёт.</p>
        <label v-if="mode !== 'setup'" class="field">Пароль шифрования
          <input v-model="current" required type="password" class="input" autocomplete="off"/>
        </label>
        <template v-if="mode !== 'locked'">
          <p class="help">Сохраните этот пароль в надёжном месте. Он понадобится на других устройствах. Используйте минимум 12 символов, латинские буквы, цифры и знаки.</p>
          <label class="field">Новый пароль шифрования
            <input v-model="passphrase" type="password" class="input" required minlength="12" autocomplete="new-password"/>
          </label>
          <label class="field">Повторите пароль
            <input v-model="confirm" type="password" class="input" required autocomplete="new-password"/>
          </label>
        </template>
      </template>
      <div class="actions">
        <button v-if="mode === 'locked'" class="link danger" type="button" :disabled="busy" @click="page('reset')">Сбросить ключи</button>
        <button v-if="mode === 'change' || mode === 'reset'" class="btn" type="button" :disabled="busy" @click="lookup">Назад</button>
        <button class="btn" :class="mode === 'reset' ? 'negative' : 'primary'" type="submit"
          :disabled="busy || !ws.online || mode === 'reset' && !agreed">
          <LoaderCircle v-if="busy" class="spinner sm"/>
          {{ mode === 'locked' ? 'Открыть ключи' : mode === 'reset' ? 'Сбросить на сервере' : mode === 'setup' ? 'Создать ключи' : 'Сохранить пароль' }}
        </button>
      </div>
    </form>
    <p v-if="result" class="note" role="status">{{ result }}</p>
    <p v-if="error" class="note error" role="alert">{{ error }}</p>
  </div>
</template>
<style scoped>
.wrap { flex-wrap: wrap; }
.wrap button { flex: 1 1 auto; }
</style>
