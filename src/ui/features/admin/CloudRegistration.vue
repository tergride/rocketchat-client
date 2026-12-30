<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { ExternalLink } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import type { OnlineRegistration, Organization, Registration, SetupApi } from '@/domain/admin/setup'
import { ActionButton, CheckField, FormActions, Notice } from '@/ui/components'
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
const accepted = ref(false)
const marketing = ref(false)
const approved = ref(false)
const intent = shallowRef<OnlineRegistration>()
const expired = ref(false)
const enabled = computed(() => ws.online && ws.server.setup === 'in_progress' && ws.management.allowed('manage-cloud'))
let timer: ReturnType<typeof setTimeout> | undefined
let registration: Registration | undefined

function clear() {
  clearTimeout(timer)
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
    <form v-else class="stack" @submit.prevent="consent">
      <strong><bdi>{{ details.name }}</bdi> · <bdi>{{ details.email }}</bdi></strong>
      <Notice>{{ t('organization.onlineData') }}</Notice>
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
      <CheckField v-model="approved" :disabled="busy" required>{{ t('organization.transfer') }}</CheckField>
      <VerificationField v-if="method" :ws="ws" :method="method" v-model="code"/>
      <FormActions submit :busy="busy" :disabled="!enabled || !ready || !accepted || !approved" @cancel="emit('back')">
        {{ t('organization.send') }}
      </FormActions>
    </form>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
  </div>
</template>

<style scoped>
.user-code { background: var(--sidebar); padding: var(--space-16); border-radius: var(--radius-control);
  font-weight: var(--weight-bold); font-size: var(--text-large); letter-spacing: .12em; text-align: center; user-select: all; }
</style>
