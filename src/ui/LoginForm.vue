<script setup lang="ts">
import { computed, onMounted, nextTick, ref, shallowRef } from 'vue'
import { ArrowLeft, ArrowRight, Eye, EyeOff, Globe2, KeyRound, LoaderCircle, LockKeyhole, UserRound } from '@lucide/vue'
import { app } from '../app/store'
import { android } from '../domain/settings'
import { inspectServer, requestEmailCode } from '../rocket/client'
import { problem } from '../rocket/errors'
import type { Server } from '../domain/model'
import { useAndroidBack } from './androidBack'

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
const userField = ref<HTMLInputElement>()
const otp = ref<HTMLInputElement>()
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
    <label v-if="!server" class="field">Адрес сервера
      <span class="control"><Globe2 /><input v-model="url" required placeholder="chat.example.com" inputmode="url" autocapitalize="off" spellcheck="false"
        :disabled="busy || relogin" autocomplete="url" data-focus aria-label="Адрес сервера" /></span>
    </label>
    <div v-else-if="!server.loginForm" class="note warning">На этом сервере отключён вход по паролю. Вход через SSO пока недоступен.</div>
    <template v-else-if="!secondFactor">
      <label class="field">Имя пользователя или почта
        <span class="control"><UserRound /><input ref="userField" v-model="login" required autocomplete="username" autocapitalize="off" spellcheck="false" :disabled="busy" /></span>
      </label>
      <label class="field">Пароль
        <span class="control"><LockKeyhole /><input v-model="password" :type="reveal ? 'text' : 'password'" required autocomplete="current-password" :disabled="busy" />
          <button type="button" class="icon" :aria-label="reveal ? 'Скрыть пароль' : 'Показать пароль'" @click="reveal = !reveal"><EyeOff v-if="reveal" /><Eye v-else /></button>
        </span>
      </label>
      <p class="help" v-if="server.ldap">Для входа через LDAP используйте корпоративные учётные данные.</p>
    </template>
    <label class="field" v-else>Код подтверждения
      <span class="control"><KeyRound /><input ref="otp" v-model="code" required autocomplete="one-time-code" inputmode="numeric" :disabled="busy" /></span>
      <span class="help">{{ emailCode ? (sent ? 'Код запрошен. Проверьте почту.' : 'Запросите письмо с кодом подтверждения.') :
        'Введите код из приложения для аутентификации или письма.' }}</span>
    </label>
    <button v-if="secondFactor && emailCode" type="button" class="link" :disabled="busy || sending" @click="mail">
      {{ sending ? 'Запрашиваем код…' : sent ? 'Запросить код повторно' : 'Получить код по почте' }}
    </button>
    <div v-if="error" class="note error" role="alert">{{ error }}</div>
    <button v-if="!server || server.loginForm" class="btn primary" type="submit" :disabled="busy || sending">
      <LoaderCircle v-if="busy" class="spinner" />
      {{ busy ? (server ? 'Входим…' : 'Проверяем сервер…') : server ? 'Войти' : 'Подключиться' }}
      <ArrowRight v-if="!busy" />
    </button>
    <template v-if="!server && !relogin">
      <div class="divider">или</div>
      <button type="button" class="btn demo" :disabled="busy" @click="app.demo()">Открыть демо</button>
    </template>
  </form>
</template>

<style scoped>
.login { gap: 20px; }
h1 { font-size: clamp(24px, 2.4vw, 33px); font-weight: 690; letter-spacing: -.048em; text-wrap: balance; }
h1.compact { font-size: 26px; overflow-wrap: anywhere; }
.lead { font-size: 14.5px; font-weight: 425; line-height: 1.62; color: var(--secondary); }
h1 + .lead, h3 + .lead { margin-top: 12px; }
.address { overflow-wrap: anywhere; font-size: 13px; }
.address span { white-space: nowrap; }
.back { align-self: flex-start; font-size: 13px; }
.field { gap: 8px; }
.control { min-height: 48px; padding: 5px 13px; border-radius: 10px; }
.control input { min-height: 34px; }
.control .icon { margin-right: -6px; }
.btn { min-height: 47px; font-size: 14px; gap: 12px; border-radius: 10px; }
.btn.primary { box-shadow: 0 3px 6px #465be919; }
.divider { display: flex; align-items: center; gap: 14px; font-size: 12px; color: var(--muted); }
.divider::before,.divider::after { content: ''; flex: 1; height: 1px; background: var(--line); }
</style>
