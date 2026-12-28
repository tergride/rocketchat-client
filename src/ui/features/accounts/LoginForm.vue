<script setup lang="ts">
import { t } from '@/i18n'
import type { TextKey } from '@/i18n/catalog'
import { ActionButton, IconButton, Notice, Spinner, TextDivider, TextField } from '@/ui/components'
import { computed, onMounted, nextTick, ref, shallowRef } from 'vue'
import { ArrowLeft, ArrowRight, Eye, EyeOff, Globe2, KeyRound, LockKeyhole, UserRound } from '@lucide/vue'
import { useClient } from '@/ui/composables/useClient'
import { android } from '@/platform/device'
import { problem } from '@/domain/errors'
import type { Server } from '@/domain/model'
import { useAndroidBack } from '@/platform/androidBack'

const app = useClient()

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
useAndroidBack(() => !!server.value && (!props.relogin || secondFactor.value), 6, back)
const userField = ref<InstanceType<typeof TextField>>()
const otp = ref<InstanceType<typeof TextField>>()
const title = computed(() => {
  if (secondFactor.value) return t('accounts.verification')
  if (server.value) return t('accounts.loginTitle', { server: server.value.name })
  return android ? t('accounts.joinTitle') : t('accounts.connectTitle')
})

function back() {
  error.value = ''
  if (secondFactor.value) {
    secondFactor.value = emailCode.value = sent.value = false
    code.value = ''
    return
  }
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
      server.value = await app.inspectServer(url.value)
      url.value = server.value.url
    } else {
      await app.authenticate(server.value, login.value, password.value, secondFactor.value ? code.value : undefined)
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
  <form class="login stack" @submit.prevent="submit">
    <button v-if="server && (!relogin || secondFactor)" type="button" class="link back" :disabled="busy || sending" @click="back"><ArrowLeft class="sm"/> {{ t('common.back') }}</button>
    <div>
      <h1 v-if="standalone" :class="{ compact: !!server }">{{ title }}</h1>
      <h3 v-else-if="server">{{ title }}</h3>
      <p class="lead" v-if="!server">{{ android ? t('accounts.addressHint') : t('accounts.joinHint') }}</p>
      <p v-else class="lead address">{{ server.url }} <span v-if="!secondFactor">· {{ server.build || server.version }}</span></p>
    </div>
    <TextField v-if="!server" v-model="url" :label="t('accounts.address')" :icon="Globe2" placeholder="chat.example.com"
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
      <p class="help" v-if="server.ldap">{{ t('accounts.ldap') }}</p>
    </template>
    <TextField v-else ref="otp" v-model="code" :label="t('common.code')" :icon="KeyRound"
      required autocomplete="one-time-code" inputmode="numeric" :disabled="busy"
      :hint="emailCode ? (sent ? t('common.emailSent') : t('accounts.requestEmail')) :
        t('accounts.codeHint')"/>
    <button v-if="secondFactor && emailCode" type="button" class="link" :disabled="busy || sending" @click="mail">
      {{ sending ? t('accounts.sendingCode') : sent ? t('accounts.resend') : t('accounts.getCode') }}
    </button>
    <Notice v-if="error" tone="error">{{ t(error) }}</Notice>
    <ActionButton v-if="!server || server.loginForm" variant="primary" type="submit" :disabled="busy || sending">
      <Spinner v-if="busy"/>
      {{ busy ? (server ? t('accounts.signingIn') : t('accounts.checking')) : server ? t('accounts.signIn') : t('accounts.connect') }}
      <ArrowRight v-if="!busy" />
    </ActionButton>
    <template v-if="!server && !relogin">
      <TextDivider>{{ t('accounts.or') }}</TextDivider>
      <ActionButton class="demo" :disabled="busy" @click="app.demo()">{{ t('accounts.demo') }}</ActionButton>
    </template>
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
.back { align-self: flex-start; font-size: var(--text-small); }
.btn { min-height: var(--control-lg); font-size: var(--text-body); gap: var(--space-12); }
.btn.primary { box-shadow: var(--shadow-primary); }
</style>
