<script setup lang="ts">
import { computed, onMounted, nextTick, ref, shallowRef } from 'vue'
import { ArrowLeft, ArrowRight, Eye, EyeOff, Globe2, KeyRound, LockKeyhole, UserRound } from '@lucide/vue'
import { app } from '../app/store'
import { android } from '../domain/settings'
import { inspectServer, requestEmailCode } from '../rocket/client'
import { problem } from '../rocket/errors'
import type { Server } from '../domain/model'
import { useAndroidBack } from './androidBack'
import ActionButton from './ActionButton.vue'
import IconButton from './IconButton.vue'
import Notice from './Notice.vue'
import Spinner from './Spinner.vue'
import TextDivider from './TextDivider.vue'
import TextField from './TextField.vue'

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
const error = ref('')
const busy = ref(false)
useAndroidBack(() => !!server.value && (!props.relogin || secondFactor.value), 6, back)
const userField = ref<InstanceType<typeof TextField>>()
const otp = ref<InstanceType<typeof TextField>>()
const title = computed(() => {
  if (secondFactor.value) return 'Подтверждение входа'
  if (server.value) return 'Вход в ' + server.value.name
  return android ? 'Присоединиться к рабочему пространству' : 'Подключение к серверу'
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
    await requestEmailCode(server.value, login.value)
    sent.value = true
    otp.value?.focus()
  } catch (e) { error.value = problem(e).message }
  finally { sending.value = false }
}

async function submit() {
  if (busy.value || sending.value) return
  busy.value = true
  error.value = ''
  try {
    if (!server.value) {
      server.value = await inspectServer(url.value)
      url.value = server.value.url
    } else {
      await app.authenticate(server.value, login.value, password.value, secondFactor.value ? code.value : undefined)
      password.value = ''
      code.value = ''
    }
  } catch (e) {
    const fault = problem(e)
    if (fault.reason === '2fa' || fault.reason === 'bad-code') {
      if (secondFactor.value) error.value = 'Код не подошёл. Попробуйте ещё раз.'
      if (!secondFactor.value || fault.factor) emailCode.value = fault.factor === 'email'
      secondFactor.value = true
      code.value = ''
    } else {
      error.value = fault.message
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
    <button v-if="server && (!relogin || secondFactor)" type="button" class="link back" :disabled="busy || sending" @click="back"><ArrowLeft class="sm"/> Назад</button>
    <div>
      <h1 v-if="standalone" :class="{ compact: !!server }">{{ title }}</h1>
      <h3 v-else-if="server">{{ title }}</h3>
      <p class="lead" v-if="!server">{{ android ? 'Введите адрес сервера Rocket.Chat.' : 'Введите адрес рабочего пространства Rocket.Chat, чтобы войти в свой аккаунт.' }}</p>
      <p v-else class="lead address">{{ server.url }} <span v-if="!secondFactor">· {{ server.build || server.version }}</span></p>
    </div>
    <TextField v-if="!server" v-model="url" label="Адрес сервера" :icon="Globe2" placeholder="chat.example.com"
      inputmode="url" autocapitalize="off" spellcheck="false" :disabled="busy || relogin" autocomplete="url" required data-focus/>
    <Notice v-else-if="!server.loginForm" tone="warning">На этом сервере отключён вход по паролю. Вход через SSO пока недоступен.</Notice>
    <template v-else-if="!secondFactor">
      <TextField ref="userField" v-model="login" label="Имя пользователя или почта" :icon="UserRound"
        required autocomplete="username" autocapitalize="off" spellcheck="false" :disabled="busy"/>
      <TextField v-model="password" label="Пароль" :icon="LockKeyhole" :type="reveal ? 'text' : 'password'"
        required autocomplete="current-password" :disabled="busy">
        <IconButton :label="reveal ? 'Скрыть пароль' : 'Показать пароль'" @click="reveal = !reveal">
          <EyeOff v-if="reveal"/><Eye v-else/>
        </IconButton>
      </TextField>
      <p class="help" v-if="server.ldap">Для входа через LDAP используйте корпоративные учётные данные.</p>
    </template>
    <TextField v-else ref="otp" v-model="code" label="Код подтверждения" :icon="KeyRound"
      required autocomplete="one-time-code" inputmode="numeric" :disabled="busy"
      :hint="emailCode ? (sent ? 'Код запрошен. Проверьте почту.' : 'Запросите письмо с кодом подтверждения.') :
        'Введите код из приложения для аутентификации или письма.'"/>
    <button v-if="secondFactor && emailCode" type="button" class="link" :disabled="busy || sending" @click="mail">
      {{ sending ? 'Запрашиваем код…' : sent ? 'Запросить код повторно' : 'Получить код по почте' }}
    </button>
    <Notice v-if="error" tone="error">{{ error }}</Notice>
    <ActionButton v-if="!server || server.loginForm" variant="primary" type="submit" :disabled="busy || sending">
      <Spinner v-if="busy"/>
      {{ busy ? (server ? 'Входим…' : 'Проверяем сервер…') : server ? 'Войти' : 'Подключиться' }}
      <ArrowRight v-if="!busy" />
    </ActionButton>
    <template v-if="!server && !relogin">
      <TextDivider>или</TextDivider>
      <ActionButton class="demo" :disabled="busy" @click="app.demo()">Открыть демо</ActionButton>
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
