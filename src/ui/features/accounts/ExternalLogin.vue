<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { ArrowLeft, ArrowUpRight, KeyRound, UserRoundCheck } from '@lucide/vue'
import { t } from '@/i18n'
import type { TextKey } from '@/i18n/catalog'
import type { Server } from '@/domain/model'
import { problem } from '@/domain/errors'
import { loginLink, manualCode, type Handoff, type SignInProvider } from '@/domain/external'
import { loginWindow, supportsLoginWindow } from '@/platform/sign-in'
import { ActionButton, Notice, Spinner, TextField } from '@/ui/components'
import { useClient } from '@/ui/composables/useClient'

const { server, invitation } = defineProps<{ server: Server; invitation?: string }>()
defineEmits<{ back: [] }>()
const app = useClient()
const providers = ref<SignInProvider[]>([])
const code = ref('')
const linkOtp = ref('')
watch(code, () => { linkOtp.value = '' })
const error = ref<TextKey>()
const busy = ref(false)
const waiting = ref(false)
const pending = shallowRef<Awaited<ReturnType<typeof app.externalLogin>>>()
let active = true
let popup: ReturnType<typeof loginWindow> | undefined

onMounted(async () => {
  if (supportsLoginWindow) providers.value = await app.signInProviders(server).catch(() => [])
})

onBeforeUnmount(() => {
  active = false
  popup?.close()
  pending.value?.cancel()
  linkOtp.value = ''
  code.value = ''
})

function providerName(provider: SignInProvider) {
  if (provider.kind === 'cas') return 'CAS · ' + provider.origin
  return provider.service
}

async function request(window: boolean, provider?: SignInProvider) {
  if (busy.value || pending.value) return
  busy.value = true
  error.value = undefined
  let grant: Handoff | undefined
  const input = code.value
  const otp = linkOtp.value.trim()
  linkOtp.value = ''
  code.value = ''
  try {
    if (window) {
      popup = loginWindow(server.url, provider)
      waiting.value = true
      grant = await popup.result
      popup = undefined
      waiting.value = false
    }
    if (!active) return
    grant ??= manualCode(server.url, input)
    const factor = grant.kind === 'login-token' ? otp : undefined
    const result = await app.externalLogin(server, grant, invitation, factor)
    if (!active) return result.cancel()
    pending.value = result
    } catch (issue) {
    const fault = problem(issue)
    if (fault.reason !== 'cancel') error.value = fault.key
  } finally {
    popup = undefined
    waiting.value = busy.value = false
  }
}

async function confirm() {
  if (!pending.value || busy.value) return
  busy.value = true
  try { await pending.value.confirm() }
  catch (issue) {
    pending.value = undefined
    error.value = problem(issue).key
  } finally { busy.value = false }
}
</script>

<template>
  <section class="stack">
    <ActionButton class="back" variant="link" :disabled="busy && !waiting" @click="$emit('back')">
      <ArrowLeft class="sm"/> {{ t('common.back') }}
    </ActionButton>
    <div>
      <h3>{{ t('accounts.ssoTitle') }}</h3>
      <p class="help"><bdi>{{ server.url }}</bdi></p>
    </div>
    <Notice v-if="error" tone="error">{{ t(error) }}</Notice>
    <template v-if="pending">
      <div class="identity">
        <UserRoundCheck/>
        <strong><bdi>{{ pending.user.name || pending.user.username }}</bdi></strong>
        <span v-if="pending.user.username" class="help">@<bdi>{{ pending.user.username }}</bdi></span>
      </div>
      <Notice tone="warning">{{ t('accounts.ssoTip') }}</Notice>
      <ActionButton variant="primary" :disabled="busy" @click="confirm">
        <Spinner v-if="busy"/>{{ t('accounts.ssoAs', { user: pending.user.username || pending.user.name || pending.user.id }) }}
      </ActionButton>
    </template>
    <Notice v-else-if="waiting" role="status"><Spinner/> {{ t('accounts.ssoWaiting') }}</Notice>
    <template v-else>
      <div v-if="supportsLoginWindow" class="providers">
        <ActionButton v-for="provider in providers" :key="providerName(provider)"
          :disabled="busy" @click="request(true, provider)">
          {{ t('accounts.ssoProvider', { provider: providerName(provider) }) }}<ArrowUpRight/>
        </ActionButton>
        <ActionButton :disabled="busy" @click="request(true)">{{ t('accounts.ssoOpen') }}<ArrowUpRight/></ActionButton>
      </div>
      <form class="stack" @submit.prevent="request(false)">
        <TextField v-model="code" type="password" :icon="KeyRound"
          :label="t('accounts.oneTime')" :hint="t('accounts.oneTimeHint')"
          :disabled="busy" autocomplete="one-time-code" spellcheck="false" autocapitalize="off" required data-focus/>
        <TextField v-if="loginLink(server.url, code)" v-model="linkOtp" type="password"
          :label="t('common.code')" :hint="t('accounts.linkOtp')" :disabled="busy" spellcheck="false" autocomplete="one-time-code"/>
        <ActionButton variant="primary" type="submit" :disabled="busy || !code.trim()">
          <Spinner v-if="busy"/>{{ t('accounts.checkCode') }}
        </ActionButton>
      </form>
    </template>
  </section>
</template>

<style scoped>
.back { align-self: flex-start; font-size: var(--text-small); }
.providers, .identity { display: grid; gap: var(--space-8); }
.help, .identity, .providers { overflow-wrap: anywhere; }
.identity { grid-template-columns: auto minmax(0, 1fr); align-items: center; }
.identity svg { grid-row: span 2; color: var(--accent); }
</style>
