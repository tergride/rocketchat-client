<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { LockKeyhole } from '@lucide/vue'
import { t } from '@/i18n'
import type { Workspace } from '@/app/sessions/workspace'
import { problem } from '@/domain/errors'
import { registrationFields, type CustomField } from '@/domain/profile'
import type { AccessStep } from '@/domain/security'
import { useClient } from '@/ui/composables/useClient'
import { ActionButton, TextField, Notice, Spinner } from '@/ui/components'
import TwoFactor from './TwoFactor.vue'
import CustomFields from './CustomFields.vue'
import PasswordHints from './PasswordHints.vue'

const { ws, step } = defineProps<{ ws: Workspace; step: AccessStep }>()
const app = useClient()
const username = ref('')
const fields = ref<CustomField[]>([])
const password = ref('')
const repeat = ref('')
const error = ref('')
const busy = ref(false)
const submitted = ref(false)

const ready = ref(step !== 'username')

async function loadUsername() {
  if (busy.value || ready.value || ws.closedSession) return
  busy.value = true
  error.value = ''
  try {
    const [custom, suggested] = await Promise.all([
      app.access(ws.server).fields(),
      ws.client.security?.usernameSuggestion().catch(() => ''),
    ])
    if (ws.closedSession || ws.identity.required !== step) return
    fields.value = custom
    if (!username.value && suggested) username.value = suggested
    ready.value = true
  } catch (e) { error.value = t(problem(e).key) }
  finally { busy.value = false }
}

onMounted(loadUsername)

async function submit() {
  if (!ready.value || busy.value || ws.closedSession || ws.identity.required !== step) return
  busy.value = true
  error.value = ''
  try {
    if (!submitted.value && step === 'password') {
      if (password.value !== repeat.value) { error.value = t('accounts.passwordMismatch'); return }
      await ws.account.profile.password(password.value)
      password.value = repeat.value = ''
      submitted.value = true
    } else if (!submitted.value && step === 'username' && ws.client.security) {
      if (!username.value.trim()) return
      await ws.client.security.username(username.value.trim(), registrationFields(fields.value))
      submitted.value = true
    }
    await ws.verifyAccess()
    if (ws.identity.required === step) {
      submitted.value = false
      error.value = t('security.incomplete')
    }
  } catch (e) {
    const failure = problem(e)
    if (failure.reason === 'expired') ws.error(e)
    else error.value = t(failure.reason === 'conflict' ? 'accounts.usernameTaken' : failure.key)
  } finally { busy.value = false }
}
</script>

<template>
  <main class="setup">
    <div class="stack setup-card">
      <div class="help">{{ ws.server.name }} · {{ ws.user.name }}</div>
      <h2><LockKeyhole/> {{ step === 'password' ? t('security.mustChange') : step === 'username' ? t('security.chooseName') : t('security.mustEnable') }}</h2>
      <Notice v-if="error" tone="error" role="alert">{{ error }}</Notice>
      <TwoFactor v-if="step === 'factor'" :ws="ws" mandatory @complete="submit"/>
      <Spinner v-else-if="!ready && busy"/>
      <ActionButton v-else-if="!ready" @click="loadUsername">{{ t('common.retry') }}</ActionButton>
      <form v-else :inert="busy" class="stack" @submit.prevent="submit">
        <template v-if="!submitted && step === 'password'">
          <p class="help">{{ t('security.beforeAccess') }}</p>
          <TextField v-model="password" :label="t('accounts.newPassword')" type="password" autocomplete="new-password" required maxlength="256" autofocus/>
          <PasswordHints :rules="ws.server.accountRules?.password" :value="password"/>
          <TextField v-model="repeat" :label="t('accounts.repeatPassword')" type="password" autocomplete="new-password" required maxlength="256"/>
        </template>
        <template v-else-if="!submitted">
          <TextField v-model="username" :label="t('accounts.handle')" autocomplete="username" autocapitalize="off" spellcheck="false" required autofocus/>
          <CustomFields :fields="fields"/>
        </template>
        <ActionButton type="submit" variant="primary" :disabled="busy">
          <Spinner v-if="busy"/>{{ submitted ? t('common.retry') : step === 'password' ? t('security.changePassword') : t('common.save') }}
        </ActionButton>
      </form>
      <ActionButton v-if="app.accounts.length > 1" :disabled="busy" @click="app.dialog('accounts')">{{ t('common.switchAccount') }}</ActionButton>
      <ActionButton variant="link" :disabled="busy" @click="app.dialog('logout', ws.key)">{{ t('common.signOut') }}</ActionButton>
    </div>
  </main>
</template>

<style scoped>
.setup { flex: 1; min-width: 0; display: flex; padding: var(--space-16); overflow: auto; background: var(--sidebar); }
.setup-card { width: min(440px, 100%); margin: auto; padding: var(--space-24); background: var(--canvas);
  border: var(--border-line); border-radius: var(--radius-dialog); box-shadow: var(--shadow-menu); overflow-wrap: anywhere; }
h2 { display: flex; align-items: center; gap: var(--space-12); }
</style>
