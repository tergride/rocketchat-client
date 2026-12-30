<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ArrowLeft } from '@lucide/vue'
import { t } from '@/i18n'
import type { TextKey } from '@/i18n/catalog'
import type { Server } from '@/domain/model'
import { registrationFields, type CustomField } from '@/domain/profile'
import { problem } from '@/domain/errors'
import { ActionButton, Notice, Spinner, TextField } from '@/ui/components'
import { useClient } from '@/ui/composables/useClient'
import CustomFields from './CustomFields.vue'
import PasswordHints from './PasswordHints.vue'
import GuestReader from './GuestReader.vue'

const { server, page, token } = defineProps<{
  server: Server
  page: 'register' | 'forgot' | 'resend' | 'reset-password' | 'verify-email' | 'guest'
  token?: string
}>()
const emit = defineEmits<{ back: [notice?: TextKey, username?: string] }>()
const app = useClient()
const api = app.access(server)
const form = reactive({ name: '', username: '', password: '', email: '', reason: '' })
const repeat = ref('')
const fields = ref<CustomField[]>([])
const first = page === 'register' && server.setup === 'pending'
const ready = ref(page !== 'register' || first)
const busy = ref(false)
const error = ref('')
const title = computed(() => t(({
  register: first ? 'accounts.firstAdmin' : 'accounts.signup', resend: 'accounts.resendVerification', forgot: 'accounts.recover', 'reset-password': 'accounts.newPassword',
  'verify-email': 'accounts.confirmEmail', guest: 'accounts.readGuest',
} as const)[page]))
const confirm = computed(() => first || page === 'reset-password' || server.entry?.confirmPassword)
async function load() {
  error.value = ''
  busy.value = true
  try { fields.value = await api.fields(); ready.value = true }
  catch (e) { error.value = t(problem(e).key) }
  finally { busy.value = false }
}
onMounted(() => { if (!ready.value) void load() })

async function submit() {
  if (busy.value || !ready.value) return
  error.value = ''
  if (confirm.value && form.password !== repeat.value) { error.value = t('accounts.passwordMismatch'); return }
  busy.value = true
  try {
    if (page === 'forgot') {
      await api.forgot(form.email)
      emit('back', 'accounts.checkMailbox')
    } else if (page === 'resend') {
      await api.resendConfirmation(form.email)
      emit('back', 'accounts.verificationRequested')
    } else if (page === 'verify-email' && token) {
      await api.verify(token)
      emit('back', 'accounts.emailConfirmed')
    } else if (page === 'register') {
      const customFields = registrationFields(fields.value)
      await api.register({ ...form, customFields }, token)
      if (first) {
        try { await app.authenticate({ ...server, setup: 'in_progress' }, form.username.trim(), form.password) }
        catch { emit('back', 'accounts.adminSignIn', form.username) }
        return
      }
      emit('back', server.entry?.approval ? 'accounts.waitApproval' : server.entry?.verify ? 'accounts.needVerify' : 'accounts.signupComplete', form.username)
    } else if (page === 'reset-password' && token) await app.resetPassword(server, token, form.password)
  } catch (e) {
    const key = problem(e).key
    if (first && key === 'accounts.setupChanged') emit('back', key)
    else if (page === 'reset-password' && key === 'accounts.resetSignIn') emit('back', key)
    else error.value = t(key)
  } finally { busy.value = false }
}
</script>

<template>
  <div class="stack">
    <ActionButton variant="link" class="back" :disabled="busy" @click="emit('back')"><ArrowLeft class="sm"/> {{ t('common.back') }}</ActionButton>
    <div>
      <h2>{{ title }}</h2>
      <p class="help">{{ server.url }}</p>
    </div>
    <GuestReader v-if="page === 'guest'" :server="server" :initial="token"/>
    <form v-else-if="ready" class="stack" @submit.prevent="submit">
      <template v-if="page === 'register'">
        <Notice v-if="first">{{ t('accounts.setupHint') }}</Notice>
        <TextField v-model="form.name" :label="t('accounts.displayName')" autocomplete="name" :required="first || server.entry?.requireName" :disabled="busy"/>
        <TextField v-model="form.username" :label="t('accounts.handle')" autocomplete="username" autocapitalize="off" spellcheck="false" required :disabled="busy"/>
      </template>
      <TextField v-if="page === 'forgot' || page === 'resend' || page === 'register'" v-model="form.email" :label="t('accounts.email')" type="email" autocomplete="email" required :disabled="busy"/>
      <template v-if="page === 'register' || page === 'reset-password'">
        <TextField v-model="form.password" :label="t('accounts.newPassword')" type="password" autocomplete="new-password" required :disabled="busy"/>
        <PasswordHints :rules="server.accountRules?.password" :value="form.password"/>
        <TextField v-if="confirm" v-model="repeat" :label="t('accounts.repeatPassword')" type="password" autocomplete="new-password" required :disabled="busy"/>
      </template>
      <template v-if="page === 'register' && !first">
        <CustomFields :fields="fields"/>
        <TextField v-if="server.entry?.approval" v-model="form.reason" :label="t('accounts.reason')" :disabled="busy"/>
        <Notice v-if="server.entry?.approval">{{ t('accounts.approval') }}</Notice>
      </template>
      <p class="help" v-if="page === 'forgot'">{{ t('accounts.recoveryHelp') }}</p>
      <p class="help" v-if="page === 'resend'">{{ t('accounts.verificationLimit') }}</p>
      <p v-if="page === 'verify-email'">{{ t('accounts.confirmHelp') }}</p>
      <ActionButton variant="primary" type="submit" :disabled="busy" large>
        <Spinner v-if="busy"/>{{ page === 'forgot' ? t('accounts.mailLink') : page === 'reset-password' ? t('accounts.saveAndLogin') : title }}
      </ActionButton>
    </form>
    <Spinner v-else-if="busy"/>
    <ActionButton v-else @click="load">{{ t('common.retry') }}</ActionButton>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
  </div>
</template>

<style scoped>
.back { align-self: flex-start; }
.help { overflow-wrap: anywhere; }
</style>
