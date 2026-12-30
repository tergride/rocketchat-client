<script setup lang="ts">
import { t } from '@/i18n'
import { ActionButton, CheckField, FormActions, Notice, SelectField, Spinner, TextField } from '@/ui/components'
import { onMounted, ref } from 'vue'
import { KeyRound, LockKeyhole, ShieldCheck } from '@lucide/vue'
import { useClient } from '@/ui/composables/useClient'
import type { Workspace } from '@/app/sessions/workspace'
import type { Encryption } from '@/domain/model'
import { ClientError, problem } from '@/domain/errors'

const app = useClient()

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
const replacing = ref('')
const changeRoom = ref<{ id: string; enabled: boolean }>()

function page(value: Mode) {
  replacing.value = ''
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
    else error.value = e instanceof DOMException ? t('security.processError') : t(problem(e).key)
  }
  finally { busy.value = false }
}

function lookup() {
  return act(async () => page(await keys.state()))
}

function emailCode() {
  return act(async () => {
    await app.requestEmailCode(ws.server, ws.user.username)
    result.value = t('common.emailSent')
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
    if (passphrase.value !== confirm.value) throw new ClientError('invalid', 'security.mismatch')
    if (mode.value === 'change') await keys.change(current.value, passphrase.value)
    else await keys.create(passphrase.value)
  }
  const changed = mode.value === 'change'
  page('ready')
  await ws.refreshKeys()
  if (changed) result.value = t('security.changed')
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
      result.value = t('security.requested')
      return
    }
    const count = await keys.share(room.id)
    result.value = count ? t('security.shared', { count }) : t('security.ready')
  })
}

function share() {
  return act(async () => {
    if (!ws.room?.encrypted) return
    const count = await keys.share(ws.room.id)
    result.value = count ? t('security.shared', { count }) : t('security.nobody')
  })
}
function replaceKey() {
  const rid = replacing.value
  if (!rid || ws.room?.id !== rid) return
  return act(async () => {
    replacing.value = ''
    await ws.resetRoomKey(rid)
    result.value = t('security.keyChanged')
  })
}

function confirmChange() {
  const action = changeRoom.value
  if (!action || action.id !== ws.room?.id) return
  return act(async () => {
    changeRoom.value = undefined
    await ws.setEncryption(action.id, action.enabled)
    result.value = action.enabled ? t('security.enabled') : t('security.disabled')
  })
}
onMounted(lookup)
</script>

<template>
  <div class="stack">
    <p class="flex muted clip"><KeyRound class="sm"/> @{{ ws.user.username }} · {{ ws.server.name }}</p>
    <div v-if="mode === 'loading'" class="flex">
      <Spinner v-if="busy" :label="t('security.checking')"/> <ActionButton v-else @click="lookup">{{ t('security.checkAgain') }}</ActionButton>
    </div>
    <section v-else-if="mode === 'ready'" class="stack">
      <div class="flex"><ShieldCheck/> <strong>{{ t('security.unlocked') }}</strong></div>
      <p class="help">{{ t('security.restart') }}</p>
      <Notice v-if="ws.room?.encrypted" class="stack">
        <h3 class="clip">{{ ws.room.title }}</h3>
        <template v-if="ws.room.keyState === 'ready'">
          <p>{{ t('security.shareHint') }}</p>
          <ActionButton :disabled="busy || !ws.online" @click="share">{{ t('security.share') }}</ActionButton>
        </template>
        <template v-else>
          <p>{{ t('security.requestHint') }}</p>
          <ActionButton variant="primary" :disabled="busy || !ws.online" @click="prepare">{{ t('security.request') }}</ActionButton>
        </template>
      </Notice>
      <template v-if="ws.room && ws.management.canManageEncryption(ws.room, true)">
        <div v-if="replacing === ws.room.id" class="stack">
          <Notice tone="warning">{{ t('security.keyWarning', { room: ws.room.title }) }}</Notice>
          <FormActions :busy="busy" destructive :disabled="!ws.online" @cancel="replacing = ''" @confirm="replaceKey">
            {{ t('security.acceptKeyReset') }}
          </FormActions>
        </div>
        <ActionButton v-else :disabled="busy || !ws.online" @click="replacing = ws.room.id; changeRoom = undefined">
          {{ t('security.newRoomKey') }}
        </ActionButton>
      </template>
      <div v-if="ws.room && !replacing && ws.management.canManageEncryption(ws.room)" class="stack">
        <p v-if="ws.room.type === 'p' && ws.room.encrypted && ws.server.encryption?.forcePrivate" class="help">{{ t('security.required') }}</p>
        <template v-else-if="changeRoom && changeRoom.id === ws.room.id && changeRoom.enabled !== ws.room.encrypted">
          <Notice tone="warning">{{ changeRoom.enabled
            ? t('security.enableHint')
            : t('security.disableHint') }}</Notice>
          <FormActions :busy="busy" :disabled="!ws.online" @cancel="changeRoom = undefined" @confirm="confirmChange">
            {{ t('security.confirm') }}
          </FormActions>
        </template>
        <ActionButton v-else :disabled="busy || !ws.online" @click="changeRoom = { id: ws.room.id, enabled: !ws.room.encrypted }">
          {{ t(ws.room.encrypted ? 'security.disableRoom' : 'security.enableRoom', { room: ws.room.title }) }}
        </ActionButton>
      </div>
      <div class="flex wrap">
        <ActionButton :disabled="busy || !ws.online" @click="page('change')">{{ t('security.changePassword') }}</ActionButton>
        <ActionButton :disabled="busy" @click="ws.lockKeys(); page('locked')"><LockKeyhole/> {{ t('security.lock') }}</ActionButton>
      </div>
    </section>
    <form v-else class="stack" @submit.prevent="act(submit)">
      <template v-if="mode === 'reset'">
        <Notice tone="warning">{{ t('security.resetWarning') }}</Notice>
        <label class="field">{{ t('security.verify') }}
          <SelectField v-model="method" :disabled="busy" :label="t('security.verify')" @change="code = result = error = ''"
            :options="[
              { value: 'totp', label: t('security.appCode') },
              { value: 'email', label: t('security.emailCode') },
              { value: 'password', label: t('security.accountPassword') },
            ]"/>
        </label>
        <TextField v-model="code" :label="method === 'password' ? t('security.accountPassword') : t('common.code')"
          required type="password" :autocomplete="method === 'password' ? 'current-password' : 'one-time-code'"/>
        <ActionButton variant="link" v-if="method === 'email'" :disabled="busy || !ws.online" @click="emailCode">{{ t('security.requestEmail') }}</ActionButton>
        <CheckField v-model="agreed" required>{{ t('security.acknowledge') }}</CheckField>
      </template>
      <template v-else>
        <p v-if="mode === 'locked'" class="help">{{ t('security.unlockHint') }}</p>
        <TextField v-if="mode !== 'setup'" v-model="current" :label="t('security.password')" required type="password" autocomplete="off"/>
        <template v-if="mode !== 'locked'">
          <p class="help">{{ t('security.passwordHint') }}</p>
          <TextField v-model="passphrase" :label="t('security.newPassword')" type="password" required minlength="12" autocomplete="new-password"/>
          <TextField v-model="confirm" :label="t('security.repeat')" type="password" required autocomplete="new-password"/>
        </template>
      </template>
      <div class="actions">
        <ActionButton variant="link" v-if="mode === 'locked'" class="danger" :disabled="busy" @click="page('reset')">{{ t('security.reset') }}</ActionButton>
        <ActionButton v-if="mode === 'change' || mode === 'reset'" :disabled="busy" @click="lookup">{{ t('common.back') }}</ActionButton>
        <ActionButton :variant="mode === 'reset' ? 'negative' : 'primary'" type="submit"
          :disabled="busy || !ws.online || mode === 'reset' && !agreed">
          <Spinner v-if="busy" class="sm"/>
          {{ mode === 'locked' ? t('security.unlock') : mode === 'reset' ? t('security.resetOnServer') : mode === 'setup' ? t('security.create') : t('security.save') }}
        </ActionButton>
      </div>
    </form>
    <Notice v-if="result" role="status">{{ result }}</Notice>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
  </div>
</template>
<style scoped>
.wrap { flex-wrap: wrap; }
.wrap button { flex: 1 1 auto; }
</style>
