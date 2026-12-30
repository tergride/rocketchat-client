<script setup lang="ts">
import { t } from '@/i18n'
import type { TextKey } from '@/i18n/catalog'
import { ActionButton, IconButton, Notice, Spinner, TextField } from '@/ui/components'
import { entryAddress, type EntryLink } from '@/domain/entry'
import { computed, defineAsyncComponent, onMounted, nextTick, ref, shallowRef } from 'vue'
import { ArrowLeft, ArrowRight, Eye, EyeOff, Globe2, KeyRound, LockKeyhole, UserRound } from '@lucide/vue'
import { useClient } from '@/ui/composables/useClient'
import { android } from '@/platform/device'
import { problem } from '@/domain/errors'
import type { Server } from '@/domain/model'
import { useAndroidBack } from '@/platform/androidBack'

const ExternalLogin = defineAsyncComponent(() => import('./ExternalLogin.vue'))
const AccessPage = defineAsyncComponent(() => import('./AccessPage.vue'))
const app = useClient()
const page = ref<'external' | 'register' | 'forgot' | 'resend' | 'reset-password' | 'verify-email' | 'guest'>()
const link = shallowRef<EntryLink>()
const note = ref<TextKey | ''>('')

const props = defineProps<{ initial?: string; relogin?: boolean; standalone?: boolean }>()
const server = shallowRef<Server>()
const url = ref(props.initial ?? '')
const login = ref(props.relogin ? app.target?.identity.user.username ?? '' : '')
const password = ref('')
const code = ref('')
const secondFactor = ref(false)
const emailCode = ref(false)
const sent = ref(false)
const sending = ref(false)
const reveal = ref(false)
const error = ref<TextKey | ''>('')
const busy = ref(false)
const invitation = computed(() => link.value?.type === 'invite' ? link.value.value : undefined)
const signup = computed(() => {
  const registration = server.value?.entry?.registration
  return server.value?.setup === 'pending' || registration === 'public' || registration === 'secret' && (invitation.value || link.value?.type === 'register')
})
useAndroidBack(() => !!server.value && (!props.relogin || secondFactor.value || !!page.value), 6, back)
const userField = ref<InstanceType<typeof TextField>>()
const otp = ref<InstanceType<typeof TextField>>()
const title = computed(() => {
  if (secondFactor.value) return t('accounts.verification')
  if (server.value) return t('accounts.loginTitle', { server: server.value.name })
  return android ? t('accounts.joinTitle') : t('accounts.connectTitle')
})

function paste(event: ClipboardEvent) {
  const value = event.clipboardData?.getData('text')
  if (!value) return
  try {
    const entry = entryAddress(value)
    if (!entry.link) return
    event.preventDefault()
    url.value = entry.server
    link.value = entry.link
  } catch { return }
}

function done(notice?: TextKey, username?: string) {
  note.value = notice ?? ''
  if (username) login.value = username
  if (server.value?.setup === 'pending' && notice) server.value = { ...server.value, setup: 'in_progress' }
  if (link.value?.type !== 'invite' && (notice || link.value?.type !== 'register')) link.value = undefined
  password.value = ''
  page.value = undefined
}

function back() {
  if (page.value) return done()
  error.value = ''
  if (secondFactor.value) {
    secondFactor.value = emailCode.value = sent.value = false
    code.value = ''
    return
  }
  link.value = undefined
  note.value = ''
  server.value = undefined
  password.value = ''
  reveal.value = false
}

async function mail() {
  if (!server.value || !secondFactor.value || !emailCode.value || sending.value) return
  sending.value = true
  error.value = ''
  try {
    await app.requestEmailCode(server.value, login.value)
    sent.value = true
    otp.value?.focus()
  } catch (e) { error.value = problem(e).key }
  finally { sending.value = false }
}

async function submit() {
  if (busy.value || sending.value) return
  busy.value = true
  error.value = ''
  try {
    if (!server.value) {
      const entry = entryAddress(url.value)
      if (entry.link) link.value = entry.link
      url.value = entry.server
      const info = await app.inspectServer(entry.server)
      if (invitation.value) await app.access(info).invite(invitation.value)
      server.value = info
      if (!props.relogin && !link.value && info.setup === 'pending') page.value = 'register'
      if (link.value?.type === 'verify-email') page.value = 'verify-email'
      if (link.value?.type === 'channel' && info.entry?.guest) page.value = 'guest'
      if (link.value?.type === 'reset-password' && info.entry?.reset) page.value = 'reset-password'
      if (link.value?.type === 'register' && signup.value) page.value = 'register'
    } else {
      await app.authenticate(server.value, login.value, password.value, secondFactor.value ? code.value : undefined, invitation.value)
      password.value = ''
      code.value = ''
    }
  } catch (e) {
    const fault = problem(e)
    if (fault.reason === '2fa' || fault.reason === 'bad-code') {
      if (secondFactor.value) error.value = 'errors.badCode'
      if (!secondFactor.value || fault.factor) emailCode.value = fault.factor === 'email'
      secondFactor.value = true
      code.value = ''
    } else {
      error.value = fault.key
      if (secondFactor.value && fault.reason === 'login') {
        secondFactor.value = emailCode.value = sent.value = false
        code.value = ''
      }
    }
  } finally {
    busy.value = false
    if (secondFactor.value) await nextTick(() => otp.value?.focus())
    else if (server.value) await nextTick(() => userField.value?.focus())
  }
}
onMounted(() => { if (props.relogin && url.value) void submit() })
</script>

<template>
  <ExternalLogin v-if="server && page === 'external'" :server="server" :invitation="invitation" @back="done"/>
  <AccessPage v-else-if="server && page && page !== 'external'" :server="server" :page="page" :token="page === 'guest' ? (link?.type === 'channel' ? link.value : undefined) : link?.value" @back="done"/>
  <form v-else class="login stack" @submit.prevent="submit">
    <ActionButton variant="link" v-if="server && (!relogin || secondFactor)" class="back" :disabled="busy || sending" @click="back"><ArrowLeft class="sm"/> {{ t('common.back') }}</ActionButton>
    <div>
      <h1 v-if="standalone" :class="{ compact: !!server }">{{ title }}</h1>
      <h3 v-else-if="server">{{ title }}</h3>
      <p class="lead" v-if="!server">{{ android ? t('accounts.addressHint') : t('accounts.joinHint') }}</p>
      <p v-else class="lead address">{{ server.url }} <span v-if="!secondFactor">· {{ server.build || server.version }}</span></p>
    </div>
    <TextField v-if="!server" :model-value="url" @update:model-value="url = $event; link = undefined" @paste="paste" :label="t('accounts.address')" :icon="Globe2" placeholder="chat.example.com"
      inputmode="url" autocapitalize="off" spellcheck="false" :disabled="busy || relogin" autocomplete="url" required data-focus/>
    <Notice v-else-if="!server.loginForm" tone="warning">{{ t('accounts.ssoOnly') }}</Notice>
    <template v-else-if="!secondFactor">
      <TextField ref="userField" v-model="login" :label="t('accounts.username')" :icon="UserRound"
        required autocomplete="username" autocapitalize="off" spellcheck="false" :disabled="busy"/>
      <TextField v-model="password" :label="t('accounts.password')" :icon="LockKeyhole" :type="reveal ? 'text' : 'password'"
        required autocomplete="current-password" :disabled="busy">
        <IconButton :label="reveal ? t('accounts.hidePassword') : t('accounts.showPassword')" @click="reveal = !reveal">
          <EyeOff v-if="reveal"/><Eye v-else/>
        </IconButton>
      </TextField>
    </template>
    <TextField v-else ref="otp" v-model="code" :label="t('common.code')" :icon="KeyRound"
      required autocomplete="one-time-code" inputmode="numeric" :disabled="busy"
      :hint="emailCode ? (sent ? t('common.emailSent') : t('accounts.requestEmail')) :
        t('accounts.codeHint')"/>
    <ActionButton variant="link" v-if="secondFactor && emailCode" :disabled="busy || sending" @click="mail">
      {{ sending ? t('accounts.sendingCode') : sent ? t('accounts.resend') : t('accounts.getCode') }}
    </ActionButton>
    <Notice v-if="note && !error" role="status">{{ t(note) }}</Notice>
    <p v-else-if="link && !error && !secondFactor" class="help">{{ t(invitation ? 'accounts.invitationPending' : 'accounts.linkReady') }}</p>
    <Notice v-if="error" tone="error">{{ t(error) }}</Notice>
    <ActionButton v-if="!server || server.loginForm" variant="primary" large type="submit" :disabled="busy || sending">
      <Spinner v-if="busy"/>
      {{ busy ? (server ? t('accounts.signingIn') : t('accounts.checking')) : server ? t('accounts.signIn') : t('accounts.connect') }}
      <ArrowRight v-if="!busy" />
    </ActionButton>
    <ActionButton v-if="server && !secondFactor" :variant="server.loginForm ? 'link' : 'primary'" :disabled="busy"
      @click="password = ''; reveal = false; error = ''; page = 'external'">{{ t('accounts.external') }}</ActionButton>
    <div v-if="server && !secondFactor" class="alternatives">
      <ActionButton v-if="server.entry?.reset && server.loginForm" variant="link" :disabled="busy" @click="page = 'forgot'">{{ t('accounts.forgot') }}</ActionButton>
      <ActionButton v-if="server.entry?.verify && server.loginForm" variant="link" :disabled="busy" @click="page = 'resend'">{{ t('accounts.resendVerification') }}</ActionButton>
      <ActionButton v-if="signup && !relogin" variant="link" :disabled="busy" @click="page = 'register'">{{ t(server.setup === 'pending' ? 'accounts.firstAdmin' : 'accounts.signup') }}</ActionButton>
      <ActionButton v-if="server.entry?.guest && !relogin" variant="link" :disabled="busy" @click="page = 'guest'">{{ t('accounts.readGuest') }}</ActionButton>
    </div>
  </form>
</template>

<style scoped>
.login { --field-height: var(--control-lg); gap: var(--space-20); }
h1 { font-size: var(--text-welcome); font-weight: var(--weight-heading); letter-spacing: -.048em; text-wrap: balance; }
h1.compact { font-size: var(--text-compact-title); overflow-wrap: anywhere; }
.lead { font-size: var(--text-message); font-weight: var(--weight-body); line-height: 1.62; color: var(--secondary); }
h1 + .lead, h3 + .lead { margin-top: var(--space-12); }
.address { overflow-wrap: anywhere; font-size: var(--text-small); }
.address span { white-space: nowrap; }
.alternatives { display: flex; flex-wrap: wrap; gap: var(--space-8) var(--space-16); justify-content: center; font-size: var(--text-small); }
.back { align-self: flex-start; font-size: var(--text-small); }
</style>
