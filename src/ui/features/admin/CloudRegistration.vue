<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { Copy, ExternalLink, Mail, Unplug } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { OnlineRegistration, Organization, Registration, SetupApi } from '@/domain/admin/setup'
import { ActionButton, CheckField, ChoiceGroup, FormActions, Notice, TextField } from '@/ui/components'
import VerificationField from '@/ui/shared/VerificationField.vue'
import { useClient } from '@/ui/composables/useClient'
import { useChallenge } from '@/ui/composables/useChallenge'
import { useWorkspaceTask } from '@/ui/composables/useWorkspaceTask'

const { ws, setup, details } = defineProps<{ ws: Workspace; setup: SetupApi; details: Organization }>()
const emit = defineEmits<{ back: []; registered: [] }>()
const app = useClient()
const challenge = useChallenge(ws)
const { code, method, ready } = challenge
const task = useWorkspaceTask(ws)
const busy = computed(() => challenge.busy.value || task.busy.value)
const error = computed(() => challenge.error.value || task.error.value)
const mode = ref('online')
const accepted = ref(false)
const marketing = ref(false)
const approved = ref(false)
const offline = ref(false)
const token = ref('')
const intent = shallowRef<OnlineRegistration>()
const expired = ref(false)
const mayRegister = computed(() => ws.management.allowed('manage-cloud') && ws.management.allowed('register-on-cloud'))
const options = computed(() => [
  { id: 'online', label: t('organization.online'), icon: Mail, disabled: busy.value },
  { id: 'offline', label: t('organization.offline'), icon: Unplug, disabled: busy.value || !mayRegister.value },
])
const enabled = computed(() => ws.online && ws.server.setup === 'in_progress' && ws.management.allowed('manage-cloud') &&
  (mode.value === 'online' || mayRegister.value))
let timer: ReturnType<typeof setTimeout> | undefined
let registration: Registration | undefined
let workspaceCode = ''

function clear() {
  clearTimeout(timer)
  workspaceCode = token.value = ''
  registration = undefined
  intent.value = undefined
}
onBeforeUnmount(clear)

function registered() {
  clear()
  emit('registered')
}

function schedule() {
  clearTimeout(timer)
  const pending = intent.value
  if (!pending || !task.current()) return
  const remaining = pending.expiresAt - Date.now()
  if (remaining <= 0) {
    expired.value = true
    return
  }
  timer = setTimeout(poll, Math.min(remaining, pending.interval))
}

function poll() {
  const pending = intent.value
  if (!pending || !task.current() || busy.value) return
  if (Date.now() >= pending.expiresAt) {
    expired.value = true
    return
  }
  void task.run(async () => {
    if (!enabled.value) return
    const complete = await pending.confirmed()
    if (!task.current() || intent.value !== pending) return
    if (complete) registered()
    else schedule()
  })
}

async function start(resend = false) {
  if (!registration || !enabled.value || !approved.value || !accepted.value || !task.current()) return
  if (mode.value === 'offline') {
    const key = await registration.offline()
    if (!task.current()) return
    workspaceCode = key
    offline.value = true
    return
  }
  clearTimeout(timer)
  const result = await registration.online(resend)
  if (task.current()) {
    intent.value = result
    expired.value = false
    schedule()
  }
}

function consent() {
  if (!ready.value || !enabled.value || !approved.value || !accepted.value || !task.current()) return
  void challenge.run(async proof => {
    const session = await setup.consent({ organization: details, marketing: marketing.value, approved: true }, proof)
    if (!task.current()) return
    registration = session
    await start()
  })
}

async function copy() {
  if (!offline.value || !workspaceCode || !task.current()) return
  try { await navigator.clipboard.writeText(workspaceCode); app.notice('chat.copiedText') }
  catch { app.notice('chat.clipboard') }
}

function finishOffline() {
  if (!enabled.value || !offline.value || !registration || !task.current() || !token.value.trim()) return
  const response = token.value
  token.value = ''
  const session = registration
  void task.run(async () => {
    await session.applyOffline(response)
    if (task.current()) registered()
  })
}
</script>

<template>
  <div class="stack">
    <h4>{{ t('organization.registration') }}</h4>
    <template v-if="intent">
      <p>{{ t('organization.wait', { email: details.email }) }}</p>
      <p class="user-code"><bdi>{{ intent.code }}</bdi></p>
      <Notice v-if="expired" tone="warning">{{ t('organization.expired') }}</Notice>
      <p v-else-if="!error" role="status" class="help">{{ t('organization.polling') }}</p>
      <div class="flex wrap">
        <ActionButton :disabled="busy" @click="emit('back')">{{ t('common.cancel') }}</ActionButton>
        <ActionButton :disabled="busy || !enabled" @click="task.run(() => start(true))">{{ t('organization.resend') }}</ActionButton>
        <ActionButton v-if="error && !expired" :disabled="busy || !enabled" @click="poll">{{ t('common.retry') }}</ActionButton>
      </div>
    </template>
    <form v-else-if="offline" class="stack" @submit.prevent="finishOffline">
      <p>{{ t('organization.instructions') }}</p>
      <Notice tone="warning">{{ t('organization.sensitive') }}</Notice>
      <ActionButton @click="copy"><Copy/>{{ t('organization.copyCode') }}</ActionButton>
      <TextField v-model="token" :label="t('organization.offlineToken')" type="password" autocomplete="off" spellcheck="false"
        :disabled="busy" required maxlength="4194304"/>
      <FormActions submit :busy="busy" :disabled="!enabled || !token.trim()" @cancel="emit('back')">{{ t('organization.apply') }}</FormActions>
    </form>
    <form v-else class="stack" @submit.prevent="consent">
      <ChoiceGroup v-model="mode" :options="options" :label="t('organization.mode')" @update:model-value="approved = false"/>
      <strong><bdi>{{ details.name }}</bdi> · <bdi>{{ details.email }}</bdi></strong>
      <Notice>{{ t(mode === 'online' ? 'organization.onlineData' : 'organization.offlineData') }}</Notice>
      <p class="help">{{ t('organization.data') }}</p>
      <div class="flex wrap">
        <ActionButton variant="link" @click="app.attempt(() => app.follow(ws, 'https://rocket.chat/terms'))">
          {{ t('organization.terms') }} <ExternalLink class="sm"/>
        </ActionButton>
        <ActionButton variant="link" @click="app.attempt(() => app.follow(ws, 'https://rocket.chat/privacy'))">
          {{ t('organization.privacy') }} <ExternalLink class="sm"/>
        </ActionButton>
      </div>
      <CheckField v-model="accepted" :disabled="busy" required>{{ t('organization.accept') }}</CheckField>
      <CheckField v-model="marketing" :disabled="busy">{{ t('organization.marketing') }}</CheckField>
      <CheckField v-model="approved" :disabled="busy" required>{{ t(mode === 'online' ? 'organization.transfer' : 'organization.generate') }}</CheckField>
      <VerificationField v-if="method" :ws="ws" :method="method" v-model="code"/>
      <FormActions submit :busy="busy" :disabled="!enabled || !ready || !accepted || !approved" @cancel="emit('back')">
        {{ t(mode === 'online' ? 'organization.send' : 'organization.prepare') }}
      </FormActions>
    </form>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
  </div>
</template>

<style scoped>
.user-code { background: var(--sidebar); padding: var(--space-16); border-radius: var(--radius-control);
  font-weight: var(--weight-bold); font-size: var(--text-large); letter-spacing: .12em; text-align: center; user-select: all; }
</style>
